import 'dart:convert';
import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  final workspaceId = '1' * 32;
  final userId = 'a' * 32;
  final endpointId = 'b' * 32;
  final certId = 'c' * 32;
  final fingerprint = 'd' * 64;

  Map<String, Object?> validSpec({Map<String, Object?> extra = const {}}) => {
    'id': endpointId,
    'name': 'Naive Main',
    'enabled': true,
    'deleted': false,
    'listen': '0.0.0.0',
    'port': 443,
    'endpoint': '203.0.113.10',
    'externalPort': 443,
    'domain': 'edge.example.com',
    'certificateId': certId,
    'quic': true,
    'ipv6': false,
    'allowPrivate': false,
    'outbound': 'direct',
    'socksAddress': '',
    'rotation': 0,
    ...extra,
  };

  Matcher invalid(String code) =>
      throwsA(isA<FormatException>().having((e) => e.message, 'message', code));

  group('NaiveEndpoint', () {
    test('accepts valid direct and socks5 specs and target helpers', () {
      expect(naiveTarget('srv-1'), 'naive/srv-1');
      expect(isNaiveTarget('naive/srv-1'), isTrue);
      expect(isNaiveTarget('tt/srv-1'), isFalse);
      expect(vpnServerId('naive/srv-1'), 'srv-1');

      final direct = NaiveEndpoint(serverId: 'srv-1', spec: validSpec());
      expect(direct.id, endpointId);
      expect(direct.enabled, isTrue);
      expect(direct.deleted, isFalse);
      expect(NaiveEndpoint.fromJson(direct.toJson()).id, endpointId);

      final socks = NaiveEndpoint(
        serverId: 'srv-1',
        spec: validSpec(
          extra: {'outbound': 'socks5', 'socksAddress': '127.0.0.1:1080'},
        ),
      );
      expect(socks.spec['outbound'], 'socks5');
      final socksV6 = NaiveEndpoint(
        serverId: 'srv-1',
        spec: validSpec(
          extra: {'outbound': 'socks5', 'socksAddress': '[::1]:1080'},
        ),
      );
      expect(socksV6.spec['socksAddress'], '[::1]:1080');
    });

    test(
      'rejects invalid domain, wildcard endpoint, multicast, deleted+enabled, socks5, adoption',
      () {
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'domain': 'localhost'}),
          ),
          invalid('naive_invalid'),
        );
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'domain': 'bad_host.example.com'}),
          ),
          invalid('naive_invalid'),
        );
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'endpoint': '0.0.0.0'}),
          ),
          invalid('naive_invalid'),
        );
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'endpoint': '[::]'}),
          ),
          invalid('naive_invalid'),
        );
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'listen': '224.0.0.1'}),
          ),
          invalid('naive_invalid'),
        );
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'deleted': true, 'enabled': true}),
          ),
          invalid('naive_invalid'),
        );
        for (final badSocks in [
          '127.0.0.1',
          'user@127.0.0.1:1080',
          '127.0.0.1:1080?x=1',
          '127.0.0.1:1080#frag',
          ' 127.0.0.1:1080',
          '127.0.0.1:1080 ',
          '127.0.0.1:1080/path',
        ]) {
          expect(
            () => NaiveEndpoint(
              serverId: 'srv-1',
              spec: validSpec(
                extra: {'outbound': 'socks5', 'socksAddress': badSocks},
              ),
            ),
            invalid('naive_invalid'),
            reason: badSocks,
          );
        }
        expect(
          () => NaiveEndpoint(
            serverId: 'srv-1',
            spec: validSpec(
              extra: {
                'adoption': {'kind': 'external'},
              },
            ),
          ),
          invalid('naive_invalid'),
        );
      },
    );
  });

  group('VpnWorkspace v8', () {
    test(
      'encodes v8 with naiveEndpoints, builds desired payload, preserves v3..v7 compat',
      () {
        final user = VpnUser(
          id: userId,
          login: 'alice',
          name: 'Alice',
          core: ProfileCore.concord,
        );
        final ep = NaiveEndpoint(serverId: 'srv-1', spec: validSpec());

        // Without naiveEndpoints: stays v7 (Concord) and omits naiveEndpoints.
        final withoutNaive = VpnWorkspace(id: workspaceId, users: [user]);
        final encodedV7 = jsonDecode(withoutNaive.encode()) as Map;
        expect(encodedV7['version'], 7);
        expect(encodedV7.containsKey('naiveEndpoints'), isFalse);

        // With naiveEndpoints: encodes v8 and round-trips.
        final withNaive = withoutNaive.copy(naiveEndpoints: [ep]);
        final encodedV8 = withNaive.encode();
        final decodedMap = jsonDecode(encodedV8) as Map;
        expect(decodedMap['version'], 8);
        expect(decodedMap['naiveEndpoints'], hasLength(1));

        final decoded = VpnWorkspace.decode(encodedV8);
        expect(decoded.naiveEndpoints.single.id, endpointId);
        expect(decoded.serverIds, contains('naive/srv-1'));
        expect(decoded.desiredResources('naive/srv-1'), hasLength(1));

        final desired = decoded.desired('naive/srv-1', workspaceId);
        expect(desired['protocol'], 'naive');
        expect(desired['panelId'], workspaceId);
        expect((desired['users'] as List).single, {
          'id': userId,
          'enabled': true,
          'login': 'alice',
        });
        validateNaivePayload(desired);

        // Duplicate IDs across protocols are rejected.
        expect(
          () => VpnWorkspace(
            id: workspaceId,
            naiveEndpoints: [ep],
            ttEndpoints: [
              TrustTunnelEndpoint(serverId: 'srv-1', spec: validSpec()),
            ],
          ),
          invalid('vpn_duplicate'),
        );
      },
    );
  });

  group('RunnerRequest naive and VpnComponent', () {
    test('builds naive requests and parses naive_apply job and response', () {
      final ws = VpnWorkspace(
        id: workspaceId,
        users: [VpnUser(id: userId, login: 'alice', name: 'Alice')],
        naiveEndpoints: [NaiveEndpoint(serverId: 'srv-1', spec: validSpec())],
      );
      final payload = ws.desired('naive/srv-1', workspaceId);

      expect(RunnerRequest.naiveDefaults().json['action'], 'naive_defaults');
      expect(
        RunnerRequest.naiveState(workspaceId).json['action'],
        'naive_state',
      );
      expect(
        RunnerRequest.naivePlan(workspaceId, payload).json['action'],
        'naive_plan',
      );
      final apply = RunnerRequest.naiveApply(
        id: endpointId,
        fingerprint: fingerprint,
        payload: payload,
      );
      expect(apply.json['kind'], 'naive_apply');
      expect(apply.json['count'], 3);

      final job = RunnerJob.fromJson({
        'id': endpointId,
        'kind': 'naive_apply',
        'status': 'succeeded',
        'checkpoint': 3,
        'count': 3,
        'interval': 1,
        'sequence': 1,
        'cancelRequested': false,
        'events': const <Object?>[],
      });
      expect(job.kind, 'naive_apply');

      final response = RunnerResponse.fromJson({
        'version': 1,
        'code': 'ok',
        'alive': true,
        'jobs': [job.toJson()],
        'naive': {'resources': const <Object?>[]},
      });
      expect(response.naive, {'resources': const <Object?>[]});
      expect(VpnComponent.values, contains(VpnComponent.naive));
    });
  });

  group('componentVersion -tunhub suffix', () {
    test(
      'treats -tunhub.<N> as stable revision ordered between patch releases',
      () {
        expect(componentVersion('1.14.11-tunhub.1'), isNotNull);
        expect(componentVersion('1.14.11-rc1'), isNull);

        expect(componentIsNewer('1.14.11-tunhub.1', '1.14.11'), isTrue);
        expect(
          componentIsNewer('1.14.11-tunhub.2', '1.14.11-tunhub.1'),
          isTrue,
        );
        expect(
          componentIsNewer('1.14.11-tunhub.10', '1.14.11-tunhub.2'),
          isTrue,
        );
        expect(componentIsNewer('1.14.12', '1.14.11-tunhub.2'), isTrue);
        expect(
          componentIsNewer('1.14.12-tunhub.1', '1.14.11-tunhub.2'),
          isTrue,
        );
        expect(componentIsNewer('1.14.11-tunhub.1', '1.14.12'), isFalse);
        expect(
          componentIsNewer('1.14.11-tunhub.1', '1.14.11-tunhub.1'),
          isFalse,
        );

        expect(
          componentIsNewer(
            '1.14.11-tunhub.1',
            '1.14.11-beta.2',
            allowPreview: true,
          ),
          isTrue,
        );
        expect(
          componentIsNewer(
            '1.14.11-tunhub.2',
            '1.14.11-tunhub.1',
            allowPreview: true,
          ),
          isTrue,
        );
        expect(
          componentIsNewer(
            '1.14.12-beta.1',
            '1.14.11-tunhub.2',
            allowPreview: true,
          ),
          isTrue,
        );
      },
    );
  });

  group('TlsFrontState and ClientTraffic with naive', () {
    test(
      'accepts naive routes as default candidates and shared port holders',
      () {
        final state = TlsFrontState.fromJson({
          'observedHash': 'a' * 64,
          'installed': true,
          'enabled': true,
          'active': true,
          'groups': [
            {
              'address': '203.0.113.10',
              'tls': 'front',
              'routes': [
                {
                  'id': endpointId,
                  'kind': 'naive',
                  'serverNames': ['edge.example.com'],
                  'port': 10443,
                },
              ],
            },
          ],
          'backends': [
            {
              'id': endpointId,
              'address': '203.0.113.10',
              'port': 10443,
              'kind': 'naive',
              'listening': true,
            },
          ],
        });
        expect(state.groups.single.defaultCandidates.single.id, endpointId);
        final opt = assessSharedPort(
          listen: '203.0.113.10',
          front: state,
          held: const [],
          holders: [
            (
              id: endpointId,
              protocol: 'naive',
              name: 'Naive Main',
              address: '203.0.113.10',
              tls: true,
              serverNames: const ['edge.example.com'],
            ),
          ],
          names: const ['other.example.com'],
        );
        expect(opt, isA<SharedPortBehindFront>());

        final reading = ServerTrafficReading.fromRunner({
          'readAt': 1700000000,
          'resources': [
            {
              'protocol': 'naive',
              'id': endpointId,
              'state': 'ok',
              'users': [
                {
                  'id': userId,
                  'down': 100,
                  'up': 50,
                  'months': [
                    {'month': '2026-12', 'down': 100, 'up': 50},
                  ],
                },
              ],
            },
          ],
        });
        final summary = ClientTrafficSummary.of(userId, {'srv-1': reading});
        expect(summary.usage('2026-12'), const TrafficUsage(100, 50));
        expect(summary.servers.single.protocols.single.protocol, 'naive');
      },
    );
  });

  group('RoutingCoreProbeTransport', () {
    test(
      'routes naive to concord, others to primary, and falls back only on runtime_unavailable control',
      () async {
        final primaryCalls = <(Map<String, Object?>?, bool, String, bool)>[];
        final concordCalls = <(Map<String, Object?>?, bool, String, bool)>[];
        var primaryControl = const CoreTrafficCheck(
          status: CoreTrafficStatus.notTested,
          code: 'runtime_unavailable',
        );
        final transport = RoutingCoreProbeTransport(
          primary: _FakeProbe((proxy, udp, iface, download) {
            primaryCalls.add((proxy, udp, iface, download));
            return proxy == null
                ? primaryControl
                : const CoreTrafficCheck(
                    status: CoreTrafficStatus.success,
                    code: 'connected',
                    tcp: true,
                  );
          }),
          concord: _FakeProbe((proxy, udp, iface, download) {
            concordCalls.add((proxy, udp, iface, download));
            return const CoreTrafficCheck(
              status: CoreTrafficStatus.success,
              code: 'connected',
              tcp: true,
              udp: true,
              udpTested: true,
            );
          }),
        );
        final token = CancellationToken();

        final naiveResult = await transport.probe(
          {'type': 'naive', 'server': '203.0.113.10'},
          token,
          udp: true,
          directInterface: 'wlan0',
          download: true,
        );
        expect(naiveResult.status, CoreTrafficStatus.success);
        expect(naiveResult.udp, isTrue);
        expect(concordCalls, hasLength(1));
        expect(concordCalls.single.$2, isTrue);
        expect(concordCalls.single.$3, 'wlan0');
        expect(concordCalls.single.$4, isTrue);
        expect(primaryCalls, isEmpty);

        final vlessResult = await transport.probe(
          {'type': 'vless', 'server': '203.0.113.10'},
          token,
          udp: false,
        );
        expect(vlessResult.status, CoreTrafficStatus.success);
        expect(primaryCalls, hasLength(1));
        expect(concordCalls, hasLength(1));

        // Control falls back to concord on runtime_unavailable.
        final fallbackControl = await transport.probe(null, token, udp: true);
        expect(fallbackControl.status, CoreTrafficStatus.success);
        expect(primaryCalls, hasLength(2));
        expect(concordCalls, hasLength(2));
        expect(concordCalls.last.$1, isNull);

        // Control does NOT fall back on other results (e.g. failed).
        primaryControl = const CoreTrafficCheck(
          status: CoreTrafficStatus.failed,
          code: 'connection_failed',
        );
        final failedControl = await transport.probe(null, token, udp: true);
        expect(failedControl.status, CoreTrafficStatus.failed);
        expect(primaryCalls, hasLength(3));
        expect(concordCalls, hasLength(2));
      },
    );
  });
}

final class _FakeProbe implements CoreProbeTransport {
  const _FakeProbe(this._handler);
  final CoreTrafficCheck Function(
    Map<String, Object?>? proxy,
    bool udp,
    String directInterface,
    bool download,
  )
  _handler;

  @override
  Future<CoreTrafficCheck> probe(
    Map<String, Object?>? proxy,
    CancellationToken cancellation, {
    required bool udp,
    String directInterface = '',
    bool download = false,
  }) async => _handler(proxy, udp, directInterface, download);
}
