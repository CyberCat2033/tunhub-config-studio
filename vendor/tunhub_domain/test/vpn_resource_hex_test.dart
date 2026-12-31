import 'dart:math';
import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  final workspaceId = '1' * 32;
  final certId = 'c' * 32;

  group('hex helpers', () {
    test('hexEncode encodes empty and full byte range in lowercase', () {
      expect(hexEncode(const []), '');
      expect(hexEncode(const [0, 1, 10, 15, 16, 255]), '00010a0f10ff');
    });

    test('isHex32 and isHex64 validate exact lowercase hex lengths', () {
      expect(isHex32('0123456789abcdef' * 2), isTrue);
      expect(isHex32('a' * 31), isFalse);
      expect(isHex32('a' * 33), isFalse);
      expect(isHex32('A' * 32), isFalse);
      expect(isHex32('g' * 32), isFalse);
      expect(isHex32(' ${'a' * 32}'), isFalse);

      expect(isHex64('0123456789abcdef' * 4), isTrue);
      expect(isHex64('f' * 63), isFalse);
      expect(isHex64('f' * 65), isFalse);
      expect(isHex64('F' * 64), isFalse);
      expect(isHex64('z' * 64), isFalse);
    });

    test(
      'newHex32Id generates valid 32-char lowercase hex and uses random',
      () {
        final a = newHex32Id(Random(42));
        final b = newHex32Id(Random(42));
        expect(isHex32(a), isTrue);
        expect(a, b);
        expect(isHex32(newHex32Id()), isTrue);
      },
    );
  });

  group('VpnResource and VpnWorkspace helpers', () {
    VlessInbound vless(
      String id, {
      String serverId = 'srv-1',
      bool enabled = true,
      bool deleted = false,
      bool internal = false,
    }) => VlessInbound(
      serverId: serverId,
      spec: {
        ...VlessInbound.defaults(),
        'id': id,
        'name': 'VLESS-$id',
        'enabled': enabled,
        'deleted': deleted,
        'endpoint': '203.0.113.1',
        'sni': 'example.com',
        'target': 'example.com:443',
        if (internal) 'internal': true,
      },
    );

    AwgInterface awg(
      String id, {
      String serverId = 'srv-1',
      bool enabled = true,
      bool deleted = false,
    }) => AwgInterface(
      serverId: serverId,
      spec: {
        'id': id,
        'name': 'AWG',
        'enabled': enabled,
        'deleted': deleted,
        'endpoint': '203.0.113.1',
        'port': 51820,
        'externalPort': 51820,
        'pool': '10.10.0.0/20',
        'pool6': '',
        'mtu': 1280,
        'keepalive': 25,
        'options': {
          for (final entry in awgOptionRules.entries)
            entry.key as String: entry.value['default'],
        },
      },
    );

    Map<String, Object?> tlsSpec(
      String id, {
      bool enabled = true,
      bool deleted = false,
    }) => {
      'id': id,
      'name': 'TLS',
      'enabled': enabled,
      'deleted': deleted,
      'listen': '0.0.0.0',
      'port': 443,
      'endpoint': '203.0.113.1',
      'externalPort': 443,
      'domain': 'edge.example.com',
      'certificateId': certId,
      'quic': true,
      'ipv6': false,
      'allowPrivate': false,
      'outbound': 'direct',
      'socksAddress': '',
      'rotation': 0,
    };

    test('isClientActive excludes disabled, deleted, and internal VLESS', () {
      final VpnResource activeVless = vless('a' * 32);
      final VpnResource internalVless = vless('b' * 32, internal: true);
      final VpnResource disabledVless = vless('c' * 32, enabled: false);
      final VpnResource deletedVless = vless(
        'd' * 32,
        enabled: false,
        deleted: true,
      );
      final VpnResource activeAwg = awg('e' * 32);
      final VpnResource disabledAwg = awg('f' * 32, enabled: false);
      final VpnResource activeTt = TrustTunnelEndpoint(
        serverId: 'srv-2',
        spec: tlsSpec('2' * 32),
      );
      final VpnResource deletedTt = TrustTunnelEndpoint(
        serverId: 'srv-2',
        spec: tlsSpec('3' * 32, enabled: false, deleted: true),
      );
      final VpnResource activeNaive = NaiveEndpoint(
        serverId: 'srv-2',
        spec: tlsSpec('4' * 32),
      );
      final VpnResource disabledNaive = NaiveEndpoint(
        serverId: 'srv-2',
        spec: tlsSpec('5' * 32, enabled: false),
      );

      expect(activeVless.isClientActive, isTrue);
      expect(internalVless.isClientActive, isFalse);
      expect(disabledVless.isClientActive, isFalse);
      expect(deletedVless.isClientActive, isFalse);
      expect(activeAwg.isClientActive, isTrue);
      expect(disabledAwg.isClientActive, isFalse);
      expect(activeTt.isClientActive, isTrue);
      expect(deletedTt.isClientActive, isFalse);
      expect(activeNaive.isClientActive, isTrue);
      expect(disabledNaive.isClientActive, isFalse);

      final ws = VpnWorkspace(
        id: workspaceId,
        inbounds: [
          activeVless as VlessInbound,
          internalVless as VlessInbound,
          disabledVless as VlessInbound,
          deletedVless as VlessInbound,
        ],
        awgInterfaces: [activeAwg as AwgInterface, disabledAwg as AwgInterface],
        ttEndpoints: [
          activeTt as TrustTunnelEndpoint,
          deletedTt as TrustTunnelEndpoint,
        ],
        naiveEndpoints: [
          activeNaive as NaiveEndpoint,
          disabledNaive as NaiveEndpoint,
        ],
        serviceMode: {
          'srv-2': ServerServiceMode(
            state: ServerServiceState.active,
            since: DateTime.utc(2026, 12, 25),
          ),
        },
      );

      expect(
        ws.activeClientResources().map((e) => (e.protocol, e.resource.id)),
        [
          (ClientProtocol.vless, 'a' * 32),
          (ClientProtocol.amneziaWg, 'e' * 32),
          (ClientProtocol.trustTunnel, '2' * 32),
          (ClientProtocol.naive, '4' * 32),
        ],
      );
      expect(
        ws
            .activeClientResources(skipServiceMode: true)
            .map((e) => (e.protocol, e.resource.id)),
        [
          (ClientProtocol.vless, 'a' * 32),
          (ClientProtocol.amneziaWg, 'e' * 32),
        ],
      );
      expect(ws.resourcesFor(ClientProtocol.vless), hasLength(4));
      expect(ws.resourcesFor(ClientProtocol.amneziaWg), hasLength(2));
      expect(ws.resourcesFor(ClientProtocol.trustTunnel), hasLength(2));
      expect(ws.resourcesFor(ClientProtocol.naive), hasLength(2));
    });

    test(
      'vpnTargetFor, allVpnTargetsFor, and clientProtocolOfTarget round-trip',
      () {
        final targets = allVpnTargetsFor('srv-1');
        expect(targets, ['srv-1', 'awg/srv-1', 'tt/srv-1', 'naive/srv-1']);
        for (final protocol in ClientProtocol.values) {
          final target = vpnTargetFor(protocol, 'srv-1');
          expect(target, protocol.targetFor('srv-1'));
          expect(clientProtocolOfTarget(target), protocol);
          expect(vpnServerId(target), 'srv-1');
        }
      },
    );

    test('VlessInbound freezes nested spec[xhttp]', () {
      final xhttp = <String, Object?>{
        'headers': <String, Object?>{'X-Custom': '1'},
        'xmux': <String, Object?>{'maxConcurrency': '16'},
      };
      final inbound = VlessInbound(
        serverId: 'srv-1',
        spec: {
          ...VlessInbound.defaults(),
          'id': 'a' * 32,
          'endpoint': '203.0.113.1',
          'sni': 'example.com',
          'target': 'example.com:443',
          'xhttp': xhttp,
        },
      );
      xhttp['headers'] = <String, Object?>{'X-Custom': 'mutated'};
      final stored = inbound.spec['xhttp'] as Map<String, Object?>;
      expect((stored['headers'] as Map)['X-Custom'], '1');
      expect(() => stored['xPaddingBytes'] = '100-200', throwsUnsupportedError);
      expect(
        () => (stored['xmux'] as Map)['maxConcurrency'] = '1',
        throwsUnsupportedError,
      );
    });
  });

  group('validateTlsEndpointSpec', () {
    Map<String, Object?> baseSpec([Map<String, Object?> extra = const {}]) => {
      'listen': '0.0.0.0',
      'endpoint': '203.0.113.10',
      'enabled': true,
      'deleted': false,
      'domain': 'edge.example.com',
      'quic': true,
      'outbound': 'direct',
      'socksAddress': '',
      ...extra,
    };

    Matcher fails(String code) => throwsA(
      isA<FormatException>().having((e) => e.message, 'message', code),
    );

    test('rejects missing or non-bool quic', () {
      final noQuic = baseSpec()..remove('quic');
      expect(
        () => validateTlsEndpointSpec(noQuic, errorCode: 'custom_err'),
        fails('custom_err'),
      );
      expect(
        () => validateTlsEndpointSpec(
          baseSpec({'quic': 'true'}),
          errorCode: 'custom_err',
        ),
        fails('custom_err'),
      );
    });

    test('rejects invalid listen, wildcard endpoint, domain, and socks5', () {
      for (final bad in [
        baseSpec({'listen': 'not-an-ip'}),
        baseSpec({'listen': '224.0.0.1'}),
        baseSpec({'endpoint': '0.0.0.0'}),
        baseSpec({'endpoint': '::'}),
        baseSpec({'endpoint': '[::]'}),
        baseSpec({'deleted': true, 'enabled': true}),
        baseSpec({'domain': 'localhost'}),
        baseSpec({'outbound': 'socks5', 'socksAddress': '127.0.0.1:1080?x=1'}),
      ]) {
        expect(
          () => validateTlsEndpointSpec(bad, errorCode: 'tls_err'),
          fails('tls_err'),
          reason: '$bad',
        );
      }
    });
  });
}
