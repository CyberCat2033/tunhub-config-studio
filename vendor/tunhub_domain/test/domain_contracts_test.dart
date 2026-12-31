import 'dart:async';

import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

final class _FakeNetwork implements IpProbeTransport {
  @override
  Future<ProbeNetwork> network() async => const ProbeNetwork('wifi-1', 'wifi');

  @override
  Future<IpProbeResult> probe(
    IpProbeTarget target,
    ProbeNetwork network,
    Duration timeout,
    CancellationToken cancellation,
  ) async {
    cancellation.check();
    return const IpProbeResult(IpProbeStatus.reachable, 1);
  }

  @override
  Future<void> cancel() async {}
}

final class _ControlledCore implements CoreProbeTransport {
  int inFlight = 0;
  int maxInFlight = 0;
  int started = 0;
  final List<Completer<CoreTrafficCheck>> gates = [];

  Completer<CoreTrafficCheck> enqueueGate() {
    final gate = Completer<CoreTrafficCheck>();
    gates.add(gate);
    return gate;
  }

  @override
  Future<CoreTrafficCheck> probe(
    Map<String, Object?>? proxy,
    CancellationToken cancellation, {
    required bool udp,
    String directInterface = '',
    bool download = false,
  }) async {
    started++;
    inFlight++;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    try {
      return await cancellation.bind(gates.removeAt(0).future);
    } finally {
      inFlight--;
    }
  }
}

void main() {
  const okTraffic = CoreTrafficCheck(
    status: CoreTrafficStatus.success,
    code: 'connected',
    tcp: true,
    udp: true,
    udpTested: true,
  );

  group('DOM-1 decodeRunnerObject hygiene', () {
    test('does not include raw malformed payload in FormatException', () {
      const secret = 'SUPER_SECRET_PASSWORD_987654';
      expect(
        () => decodeRunnerObject('garbage $secret not json'),
        throwsA(
          isA<FormatException>()
              .having((e) => e.message, 'message', 'invalid_runner_response')
              .having((e) => e.toString(), 'toString', isNot(contains(secret))),
        ),
      );
    });
  });

  group('DOM-2 ConnectionProbeEngine single-flight and cancellation', () {
    ConnectionProbeEngine makeEngine(_ControlledCore core) =>
        ConnectionProbeEngine(
          core: core,
          network: _FakeNetwork(),
          controls: [
            for (var i = 1; i <= 10; i++)
              IpControl('c$i', 'p$i', IpProbeTarget('192.0.2.$i', 443)),
          ],
          clock: () => DateTime.utc(2026, 12, 25),
        );

    test(
      'serializes concurrent checks and hands off ownership without overlap',
      () async {
        final core = _ControlledCore();
        final engine = makeEngine(core);
        final g1 = core.enqueueGate();
        final g2 = core.enqueueGate();
        final g3 = core.enqueueGate();

        final f1 = engine.check({'type': 'vless'}, CancellationToken());
        final f2 = engine.check({'type': 'vless'}, CancellationToken());
        final f3 = engine.check({'type': 'vless'}, CancellationToken());

        // Let f1 reach core.probe while f2 and f3 wait in queue.
        await Future<void>.delayed(Duration.zero);
        expect(core.started, 1);
        expect(core.maxInFlight, 1);

        // Complete f1 and synchronously enqueue a 4th caller in the same turn
        // before f2's microtask runs: f4 must queue, not overlap with f2.
        final g4 = core.enqueueGate();
        g1.complete(okTraffic);
        final f4 = engine.check({'type': 'vless'}, CancellationToken());

        expect((await f1).status, ConnectionCheckStatus.working);
        await Future<void>.delayed(Duration.zero);
        expect(core.maxInFlight, 1);

        g2.complete(okTraffic);
        expect((await f2).status, ConnectionCheckStatus.working);
        g3.complete(okTraffic);
        expect((await f3).status, ConnectionCheckStatus.working);
        g4.complete(okTraffic);
        expect((await f4).status, ConnectionCheckStatus.working);
        expect(core.started, 4);
        expect(core.maxInFlight, 1);
      },
    );

    test(
      'queued caller cancelled while waiting returns cancelled without throwing',
      () async {
        final core = _ControlledCore();
        final engine = makeEngine(core);
        final g1 = core.enqueueGate();
        final g3 = core.enqueueGate();

        final t1 = CancellationToken();
        final t2 = CancellationToken();
        final t3 = CancellationToken();

        final f1 = engine.check({'type': 'vless'}, t1);
        final f2 = engine.check({'type': 'vless'}, t2);
        final f3 = engine.check({'type': 'vless'}, t3);

        await Future<void>.delayed(Duration.zero);
        t2.cancel();
        final r2 = await f2;
        expect(r2.status, ConnectionCheckStatus.cancelled);
        expect(r2.code, 'cancelled');

        g1.complete(okTraffic);
        expect((await f1).status, ConnectionCheckStatus.working);
        g3.complete(okTraffic);
        expect((await f3).status, ConnectionCheckStatus.working);
        expect(core.started, 2);
      },
    );

    test(
      'queued caller cancelled synchronously right before active finishes does not leak lock',
      () async {
        final core = _ControlledCore();
        final engine = makeEngine(core);
        final g1 = core.enqueueGate();
        final g3 = core.enqueueGate();

        final t2 = CancellationToken();
        final f1 = engine.check({'type': 'vless'}, CancellationToken());
        final f2 = engine.check({'type': 'vless'}, t2);
        final f3 = engine.check({'type': 'vless'}, CancellationToken());

        await Future<void>.delayed(Duration.zero);
        // Cancel t2 and complete g1 in the same synchronous turn so t2's catch
        // has not removed its waiter yet when f1's finally runs.
        t2.cancel();
        g1.complete(okTraffic);

        expect((await f1).status, ConnectionCheckStatus.working);
        expect((await f2).status, ConnectionCheckStatus.cancelled);
        g3.complete(okTraffic);
        expect((await f3).status, ConnectionCheckStatus.working);
        expect(core.maxInFlight, 1);
      },
    );
  });

  group('DOM-3 PublicationSettings.fromJson and DOM-12 PublicationTarget', () {
    Map<String, dynamic> baseSettings([
      Map<String, dynamic> extra = const {},
    ]) => {
      'version': 1,
      'accountKey': 'acct-1',
      'folderId': 'folder-1',
      'folderName': 'Profiles',
      'access': 'private',
      'enabled': true,
      'folderReady': true,
      ...extra,
    };

    test('validates access via enum names and rejects invalid values', () {
      expect(
        PublicationSettings.fromJson(baseSettings()).access,
        PublicationAccess.private,
      );
      expect(
        PublicationSettings.fromJson(baseSettings({'access': 'link'})).access,
        PublicationAccess.link,
      );
      for (final bad in [
        baseSettings()..remove('access'),
        baseSettings({'access': null}),
        baseSettings({'access': 123}),
        baseSettings({'access': 'public'}),
      ]) {
        expect(
          () => PublicationSettings.fromJson(bad),
          throwsA(
            isA<PublicationFailure>().having(
              (e) => e.issue,
              'issue',
              PublicationIssue.invalid,
            ),
          ),
        );
      }
    });

    test('PublicationTarget.parse handles both Drive hosts accurately', () {
      expect(
        PublicationTarget.parse(
          'https://drive.google.com/file/d/abc_123/view?resourcekey=rk1',
        ).fileId,
        'abc_123',
      );
      expect(
        PublicationTarget.parse(
          'https://drive.google.com/u/0/uc?id=file_456',
        ).fileId,
        'file_456',
      );
      expect(
        PublicationTarget.parse(
          'https://drive.usercontent.google.com/download?id=file_789',
        ).fileId,
        'file_789',
      );
      for (final bad in [
        'https://drive.usercontent.google.com/u/0/download?id=file_789',
        'https://drive.usercontent.google.com/file/d/file_789/view',
        'https://drive.google.com/open?id=a&id=b',
      ]) {
        expect(
          () => PublicationTarget.parse(bad),
          throwsA(
            isA<PublicationFailure>().having(
              (e) => e.issue,
              'issue',
              PublicationIssue.invalid,
            ),
          ),
        );
      }
    });
  });

  group('DOM-4 canonicalValue and freezeJson Map<dynamic, dynamic>', () {
    test(
      'canonicalValue sorts untyped nested maps and rejects non-string keys',
      () {
        final dynamic nested = <dynamic, dynamic>{'b': 2, 'a': 1};
        final dynamic root = <dynamic, dynamic>{
          'z': [nested],
          'a': 'ok',
        };
        expect(canonicalJson(root), '{"a":"ok","z":[{"a":1,"b":2}]}');
        expect(
          () => canonicalValue(<dynamic, dynamic>{1: 'bad'}),
          throwsA(isA<FormatException>()),
        );
      },
    );

    test(
      'freezeJson freezes untyped nested maps and rejects non-string keys',
      () {
        final dynamic nested = <dynamic, dynamic>{'k': 'v'};
        final dynamic root = <dynamic, dynamic>{
          'nested': nested,
          'list': <dynamic>[nested],
        };
        final frozen = freezeJson(root) as Map<String, Object?>;
        expect(() => frozen['x'] = 1, throwsUnsupportedError);
        expect(
          () => (frozen['nested'] as Map)['k'] = 'mutated',
          throwsUnsupportedError,
        );
        expect(
          () => ((frozen['list'] as List).first as Map)['k'] = 'mutated',
          throwsUnsupportedError,
        );
        expect(
          () => freezeJson(<dynamic, dynamic>{42: 'bad'}),
          throwsA(isA<FormatException>()),
        );
      },
    );
  });

  group('DOM-5 RunnerJob.fromJson schema-driven kinds', () {
    Map<String, dynamic> jobJson(String kind, {int count = 3}) => {
      'id': 'a' * 32,
      'kind': kind,
      'status': 'running',
      'checkpoint': 0,
      'count': count,
      'interval': 1,
      'sequence': 1,
      'cancelRequested': false,
      'events': const <Object?>[],
    };

    test('accepts schema kinds and rejects unknown kind', () {
      expect(RunnerJob.fromJson(jobJson('naive_apply')).kind, 'naive_apply');
      expect(
        RunnerJob.fromJson(jobJson('panel_install', count: 6)).kind,
        'panel_install',
      );
      expect(
        () => RunnerJob.fromJson(jobJson('unknown_kind')),
        throwsA(
          isA<FormatException>().having(
            (e) => e.message,
            'message',
            'runner_job',
          ),
        ),
      );
    });
  });

  group('DOM-9 ClientProtocol metadata', () {
    test(
      'exposes consistent prefixes, wire names, flags, and Mihomo types',
      () {
        expect(ClientProtocol.vless.usesPanel, isTrue);
        expect(ClientProtocol.amneziaWg.usesSharedFront, isFalse);
        expect(ClientProtocol.trustTunnel.hasUserLogin, isTrue);
        expect(ClientProtocol.naive.hasUserLogin, isTrue);
        for (final protocol in ClientProtocol.values) {
          expect(ClientProtocol.fromMihomoType(protocol.mihomoType), protocol);
          expect(
            ClientProtocol.fromMihomoTypeLabel(protocol.mihomoTypeLabel),
            protocol,
          );
          expect(protocol.errorPrefix, '${protocol.wireName}_');
        }
        expect(ClientProtocol.fromMihomoType('unknown'), isNull);
        expect(ClientProtocol.fromMihomoTypeLabel('Unknown'), isNull);
      },
    );
  });
}
