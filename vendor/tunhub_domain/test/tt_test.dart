import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  final endpointId = 'b' * 32;
  final certId = 'c' * 32;

  Map<String, Object?> validSpec({Map<String, Object?> extra = const {}}) => {
    'id': endpointId,
    'name': 'TT Main',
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

  Matcher invalidTt() => throwsA(
    isA<FormatException>().having((e) => e.message, 'message', 'tt_invalid'),
  );

  test('accepts valid direct and socks5 host:port specs', () {
    expect(
      TrustTunnelEndpoint(serverId: 'srv-1', spec: validSpec()).id,
      endpointId,
    );
    for (final addr in [
      '127.0.0.1:1080',
      '[::1]:1080',
      'proxy.example.com:1080',
    ]) {
      final ep = TrustTunnelEndpoint(
        serverId: 'srv-1',
        spec: validSpec(extra: {'outbound': 'socks5', 'socksAddress': addr}),
      );
      expect(ep.spec['socksAddress'], addr, reason: addr);
    }
  });

  test(
    'rejects wildcard endpoints including [::] and invalid socks5 addresses',
    () {
      for (final endpoint in ['0.0.0.0', '::', '[::]']) {
        expect(
          () => TrustTunnelEndpoint(
            serverId: 'srv-1',
            spec: validSpec(extra: {'endpoint': endpoint}),
          ),
          invalidTt(),
          reason: endpoint,
        );
      }
      for (final badSocks in [
        '127.0.0.1',
        '127.0.0.1:0',
        '127.0.0.1:65536',
        '[not-ipv6]:1080',
        'user@127.0.0.1:1080',
        '127.0.0.1:1080?x=1',
        '127.0.0.1:1080#frag',
        ' 127.0.0.1:1080',
        '127.0.0.1:1080 ',
        '127.0.0.1:1080/path',
      ]) {
        expect(
          () => TrustTunnelEndpoint(
            serverId: 'srv-1',
            spec: validSpec(
              extra: {'outbound': 'socks5', 'socksAddress': badSocks},
            ),
          ),
          invalidTt(),
          reason: badSocks,
        );
      }
    },
  );
}
