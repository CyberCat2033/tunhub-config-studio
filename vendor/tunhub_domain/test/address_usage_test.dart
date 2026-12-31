import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  const serverId = 'srv-1';
  const otherServer = 'srv-2';
  final workspaceId = 'a' * 32;

  VlessInbound vless({
    String server = serverId,
    required String id,
    required String name,
    required String listen,
    int port = 443,
    bool enabled = true,
    bool deleted = false,
  }) => VlessInbound(
    serverId: server,
    spec: {
      ...VlessInbound.defaults(),
      'id': id,
      'name': name,
      'listen': listen,
      'port': port,
      'endpoint': listen == '0.0.0.0' ? '64.188.95.229' : listen,
      'externalPort': port,
      'sni': 'example.com',
      'target': 'example.com:443',
      'enabled': enabled,
      'deleted': deleted,
    },
  );

  TrustTunnelEndpoint tt({
    required String id,
    required String name,
    required String listen,
    int port = 443,
    bool enabled = true,
  }) => TrustTunnelEndpoint(
    serverId: serverId,
    spec: {
      'id': id,
      'name': name,
      'enabled': enabled,
      'deleted': false,
      'listen': listen,
      'port': port,
      'domain': 'tt.example.com',
      'endpoint': 'tt.example.com',
      'externalPort': port,
      'certificateId': 'b' * 32,
      'outbound': 'direct',
      'socksAddress': '',
      'quic': false,
      'ipv6': false,
      'allowPrivate': false,
      'rotation': 0,
    },
  );

  NaiveEndpoint naive({
    required String id,
    required String name,
    required String listen,
    int port = 443,
  }) => NaiveEndpoint(
    serverId: serverId,
    spec: {
      'id': id,
      'name': name,
      'enabled': true,
      'deleted': false,
      'listen': listen,
      'port': port,
      'domain': 'naive.example.com',
      'endpoint': 'naive.example.com',
      'externalPort': port,
      'certificateId': 'c' * 32,
      'outbound': 'direct',
      'socksAddress': '',
      'quic': false,
      'ipv6': false,
      'allowPrivate': false,
      'rotation': 0,
    },
  );

  AwgInterface awg({
    required String id,
    required String name,
    required String endpoint,
    int port = 51820,
  }) => AwgInterface(
    serverId: serverId,
    spec: {
      'id': id,
      'name': name,
      'enabled': true,
      'deleted': false,
      'endpoint': endpoint,
      'port': port,
      'externalPort': port,
      'pool': '10.66.0.0/24',
      'pool6': '',
      'mtu': 1280,
      'keepalive': 0,
      'options': {
        for (final entry in awgOptionRules.entries)
          entry.key as String: entry.value['default'],
      },
    },
  );

  test(
    'maps managed protocols, relay, exit IP, SSH and ignores other servers',
    () {
      final vlessMainId = '1' * 32;
      final vlessRelayId = '2' * 32;
      final vlessOffId = '3' * 32;
      final ttId = '4' * 32;
      final naiveId = '5' * 32;
      final awgId = '6' * 32;
      final workspace = VpnWorkspace(
        id: workspaceId,
        inbounds: [
          vless(id: vlessMainId, name: 'Main', listen: '64.188.95.229'),
          vless(id: vlessRelayId, name: 'Relay', listen: '77.239.122.9'),
          vless(
            id: vlessOffId,
            name: 'Backup',
            listen: '201.10.73.243',
            port: 8443,
            enabled: false,
          ),
          vless(
            server: otherServer,
            id: '7' * 32,
            name: 'Other',
            listen: '201.10.73.239',
          ),
        ],
        ttEndpoints: [tt(id: ttId, name: 'EU-TT', listen: '64.188.95.229')],
        naiveEndpoints: [
          naive(id: naiveId, name: 'Concord', listen: '64.188.113.159'),
        ],
        awgInterfaces: [
          awg(id: awgId, name: 'Mobile', endpoint: '64.188.113.159'),
        ],
      );

      final usage = collectServerAddressUsage(
        serverId: serverId,
        workspace: workspace,
        panels: [
          {
            'port': 2053,
            'inbounds': [
              {
                'id': 11,
                'name': 'TunHub:$workspaceId:$vlessMainId',
                'listen': '64.188.95.229',
                'port': 443,
                'protocol': 'vless',
                'enabled': true,
              },
              {
                'id': 12,
                'name': 'TunHub:$workspaceId:$vlessRelayId',
                'listen': '77.239.122.9',
                'port': 443,
                'protocol': 'vless',
                'enabled': true,
              },
            ],
          },
        ],
        relayInboundIds: const {12},
        exitIp: const ExitIpState(
          observedHash: 'h',
          enabled: true,
          ipv4: '77.239.122.9',
        ),
        sshAddress: '64.188.95.229',
        sshPort: 22,
      );

      final primary = usage.of('64.188.95.229');
      expect(primary.map((u) => (u.kind, u.name, u.port)), [
        (AddressServiceKind.vless, 'Main', 443),
        (AddressServiceKind.trustTunnel, 'EU-TT', 443),
        (AddressServiceKind.ssh, '', 22),
      ]);

      // Current edited resource moves first on its IP.
      final reordered = usage.of('64.188.95.229', currentId: ttId);
      expect(reordered.first.id, ttId);

      expect(usage.of('64.188.113.159').map((u) => (u.kind, u.name, u.port)), [
        (AddressServiceKind.naiveProxy, 'Concord', 443),
        (AddressServiceKind.amneziaWg, 'Mobile', 51820),
      ]);

      expect(usage.of('77.239.122.9').map((u) => (u.kind, u.name, u.port)), [
        (AddressServiceKind.vlessRelay, 'Relay', 443),
        (AddressServiceKind.exitIp, '', null),
      ]);

      expect(usage.of('201.10.73.239'), isEmpty);

      final disabled = usage.of('201.10.73.243');
      expect(disabled, hasLength(1));
      expect(disabled.first.enabled, isFalse);
      expect(disabled.first.name, 'Backup');
    },
  );

  test(
    'deduplicates adopted resources, filters explained foreign ports and reports wildcards',
    () {
      final adoptedId = '8' * 32;
      final workspace = VpnWorkspace(
        id: workspaceId,
        inbounds: [
          VlessInbound(
            serverId: serverId,
            spec: {
              'id': adoptedId,
              'name': 'Adopted VLESS',
              'enabled': true,
              'deleted': false,
              'endpoint': '64.188.95.229',
              'port': 443,
              'externalPort': 443,
              'transport': 'tcp',
              'security': 'none',
              'adoption': {
                'sourceId': '21',
                'observedHash': 'f' * 64,
                'panelId': 'e' * 32,
                'panelPort': 2053,
              },
            },
          ),
        ],
      );

      final usage = collectServerAddressUsage(
        serverId: serverId,
        workspace: workspace,
        panels: [
          {
            'port': 2053,
            'inbounds': [
              {
                'id': 21,
                'name': 'Old panel remark',
                'listen': '64.188.95.229',
                'port': 443,
                'protocol': 'vless',
                'enabled': true,
              },
              {
                'id': 22,
                'name': 'Legacy',
                'listen': '',
                'port': 8443,
                'protocol': 'vmess',
                'enabled': true,
              },
            ],
          },
        ],
        front: const TlsFrontState(
          observedHash: 'h',
          foreign: [
            // Explained by Adopted VLESS on 64.188.95.229:443 -> must be skipped.
            (address: '64.188.95.229', port: 443, program: 'other'),
            // Unexplained nginx on another IP -> must appear.
            (address: '64.188.113.159', port: 443, program: 'nginx'),
          ],
        ),
      );

      expect(usage.of('64.188.95.229'), hasLength(1));
      expect(usage.of('64.188.95.229').first.name, 'Adopted VLESS');

      expect(usage.of('64.188.113.159'), hasLength(1));
      expect(usage.of('64.188.113.159').first.kind, AddressServiceKind.foreign);
      expect(usage.of('64.188.113.159').first.name, 'nginx');

      final wildcards = usage.wildcardServices;
      expect(wildcards, hasLength(1));
      expect(wildcards.first.wildcard, '0.0.0.0');
      expect(wildcards.first.service.protocolLabel, '3x-ui · VMess');
      expect(wildcards.first.service.port, 8443);
    },
  );
}
