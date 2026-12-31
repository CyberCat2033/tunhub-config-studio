import 'dart:convert';

import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';
import 'package:tunhub_profile_compiler/tunhub_profile_compiler.dart';
import 'package:yaml/yaml.dart';

const _workspaceId = 'a1111111111111111111111111111111';
const _serverOne = 'one';
const _serverTwo = 'two';
const _mihomoUserId = 'b2222222222222222222222222222222';
const _concordUserId = 'c3333333333333333333333333333333';

VlessInbound _vless(String server, String id, String name) => VlessInbound(
  serverId: server,
  spec: {
    ...VlessInbound.defaults(),
    'id': id,
    'name': name,
    'endpoint': '203.0.113.1',
    'sni': 'example.com',
    'target': 'example.com:443',
  },
);

AwgInterface _awg(String server, String id, String name) => AwgInterface(
  serverId: server,
  spec: {
    'id': id,
    'name': name,
    'enabled': true,
    'deleted': false,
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

TrustTunnelEndpoint _tt(String server, String id, String name) =>
    TrustTunnelEndpoint(
      serverId: server,
      spec: {
        'id': id,
        'name': name,
        'enabled': true,
        'deleted': false,
        'listen': '0.0.0.0',
        'port': 443,
        'endpoint': '203.0.113.1',
        'externalPort': 443,
        'domain': 'vpn.example.com',
        'certificateId': '07777777777777777777777777777777',
        'quic': false,
        'ipv6': false,
        'allowPrivate': false,
        'outbound': 'direct',
        'socksAddress': '127.0.0.1:1080',
        'rotation': 0,
      },
    );

Map<String, dynamic> _observed(
  String id,
  Map<String, Object?> spec,
  List<VpnUser> users,
  Map<String, Object?> Function(VpnUser user) client,
) => {
  'id': id,
  'workspaceId': _workspaceId,
  'spec': spec,
  'confirmed': true,
  'publicKey': 'server-public-key',
  'shortId': '0123456789abcdef',
  'headerProtectionKey': 'header-key',
  'clients': [for (final u in users) client(u)],
};

List<PreparedProxy> _accessesFor(VpnWorkspace workspace, VpnUser user) => [
  if (user.core.supports(ClientProtocol.vless))
    ...vlessUserAccesses(workspace, user.id, skipServiceMode: true),
  if (user.core.supports(ClientProtocol.amneziaWg))
    ...awgUserAccesses(workspace, user.id, skipServiceMode: true),
  if (user.core.supports(ClientProtocol.trustTunnel))
    ...ttUserAccesses(workspace, user.id, skipServiceMode: true),
];

ProfileResult _compileFor(
  VpnWorkspace workspace,
  VpnUser user,
  String template,
) => const ProfileCompiler().compile(
  template: template,
  userId: user.id,
  accesses: _accessesFor(workspace, user),
  hiddenProxies: serviceModeProxyNames(workspace, user.id),
  core: user.core,
  coreExcludedProxies: coreExcludedProxyNames(workspace, user.id),
  excludedProtocols: excludedProtocolsForUser(workspace, user),
);

List<String> _proxyNames(String yaml) {
  final doc = jsonDecode(jsonEncode(loadYaml(yaml))) as Map;
  return [
    for (final p in (doc['proxies'] as List).cast<Map>()) p['name'] as String,
  ];
}

Map<String, Object?> _group(String yaml, String name) {
  final doc = jsonDecode(jsonEncode(loadYaml(yaml))) as Map;
  return Map<String, Object?>.from(
    (doc['proxy-groups'] as List).cast<Map>().singleWhere(
      (g) => g['name'] == name,
    ),
  );
}

void main() {
  final mihomoUser = VpnUser(
    id: _mihomoUserId,
    login: 'alice',
    name: 'Alice',
    core: ProfileCore.mihomo,
  );
  final concordUser = VpnUser(
    id: _concordUserId,
    login: 'alice_c',
    name: 'Alice',
    core: ProfileCore.concord,
  );
  final vless1 = _vless(_serverOne, '1' * 32, 'Main');
  final vless2 = _vless(_serverTwo, '2' * 32, 'Main');
  final awg1 = _awg(_serverOne, '3' * 32, 'AWG');
  final tt1 = _tt(_serverOne, '4' * 32, 'TT');
  final users = [mihomoUser, concordUser];

  final fullWorkspace = VpnWorkspace(
    id: _workspaceId,
    users: users,
    inbounds: [vless1, vless2],
    awgInterfaces: [awg1],
    ttEndpoints: [tt1],
    servers: {
      _serverOne: {
        'observed': [
          _observed(
            vless1.id,
            vless1.spec,
            users,
            (u) => {
              'id': u.id,
              'enabled': true,
              'uuid': 'aaaaaaaa-aaaa-4aaa-8aaa-${u.id.substring(0, 12)}',
            },
          ),
        ],
      },
      _serverTwo: {
        'observed': [
          _observed(
            vless2.id,
            vless2.spec,
            users,
            (u) => {
              'id': u.id,
              'enabled': true,
              'uuid': 'bbbbbbbb-bbbb-4bbb-8bbb-${u.id.substring(0, 12)}',
            },
          ),
        ],
      },
      awgTarget(_serverOne): {
        'observed': [
          _observed(
            awg1.id,
            awg1.spec,
            users,
            (u) => {
              'id': u.id,
              'enabled': true,
              'address': u.id == _mihomoUserId ? '10.10.0.2' : '10.10.0.3',
              'privateKey': 'client-private-key',
              'presharedKey': 'client-preshared-key',
            },
          ),
        ],
      },
      ttTarget(_serverOne): {
        'observed': [
          _observed(
            tt1.id,
            tt1.spec,
            users,
            (u) => {
              'id': u.id,
              'enabled': true,
              'username': u.login,
              'password': 'client-password',
            },
          ),
        ],
      },
    },
  );

  final allProxiesTemplate = jsonEncode({
    'proxies': <Object?>[],
    'proxy-groups': [
      {'name': 'ALL', 'type': 'select', 'include-all-proxies': true},
    ],
    'rules': ['MATCH,ALL'],
  });

  test('mihomo includes VLESS+AWG+TT while concord excludes TT', () {
    final mihomo = _compileFor(fullWorkspace, mihomoUser, allProxiesTemplate);
    final concord = _compileFor(fullWorkspace, concordUser, allProxiesTemplate);

    expect(mihomo.hasBlockingErrors, isFalse);
    expect(concord.hasBlockingErrors, isFalse);
    expect(mihomo.core, ProfileCore.mihomo);
    expect(concord.core, ProfileCore.concord);
    expect(mihomo.excludedProtocols, isEmpty);
    expect(concord.excludedProtocols, [ClientProtocol.trustTunnel]);

    final mihomoNames = _proxyNames(mihomo.yaml!);
    final concordNames = _proxyNames(concord.yaml!);
    expect(mihomoNames, contains('TrustTunnel-Alice_one'));
    expect(concordNames, isNot(contains('TrustTunnel-Alice_one')));
    // VLESS and AWG proxy names must stay identical across cores.
    expect(
      concordNames,
      mihomoNames.where((n) => !n.startsWith('TrustTunnel-')).toList(),
    );
  });

  test('explicit TT reference is pruned for concord and empties cleanly', () {
    final mixedGroupTemplate = jsonEncode({
      'proxies': <Object?>[],
      'proxy-groups': [
        {
          'name': 'Pick',
          'type': 'select',
          'proxies': [
            'VLESS-Alice_one-Main',
            'TrustTunnel-Alice_one',
            'AmneziaWG-Alice_one',
          ],
        },
      ],
      'rules': ['MATCH,Pick'],
    });
    final pruned = _compileFor(fullWorkspace, concordUser, mixedGroupTemplate);
    expect(pruned.hasBlockingErrors, isFalse);
    expect(_group(pruned.yaml!, 'Pick')['proxies'], [
      'VLESS-Alice_one-Main',
      'AmneziaWG-Alice_one',
    ]);
    expect(pruned.yaml, isNot(contains('TrustTunnel-Alice_one')));

    final ttOnlyGroupTemplate = jsonEncode({
      'proxies': <Object?>[],
      'proxy-groups': [
        {
          'name': 'OnlyTT',
          'type': 'select',
          'proxies': ['TrustTunnel-Alice_one'],
        },
      ],
      'rules': ['MATCH,OnlyTT'],
    });
    final empty = _compileFor(fullWorkspace, concordUser, ttOnlyGroupTemplate);
    expect(empty.hasBlockingErrors, isTrue);
    expect(empty.yaml, isNull);
    expect(
      empty.diagnostics
          .where((d) => d.severity == DiagnosticSeverity.error)
          .map((d) => (d.code, d.subject)),
      [('core_excluded_group_empty', 'OnlyTT')],
    );
  });

  test(
    'service_mode_group_empty still fires and mixed drop reports core error',
    () {
      final serviced = fullWorkspace.copy(
        serviceMode: {
          _serverTwo: ServerServiceMode(
            state: ServerServiceState.active,
            since: DateTime.utc(2026, 12, 23),
          ),
        },
      );
      final serviceOnlyTemplate = jsonEncode({
        'proxies': <Object?>[],
        'proxy-groups': [
          {
            'name': 'OnlyServiced',
            'type': 'select',
            'proxies': ['VLESS-Alice_two-Main'],
          },
        ],
        'rules': ['MATCH,OnlyServiced'],
      });
      final serviceEmpty = _compileFor(
        serviced,
        concordUser,
        serviceOnlyTemplate,
      );
      expect(serviceEmpty.yaml, isNull);
      expect(
        serviceEmpty.diagnostics
            .where((d) => d.severity == DiagnosticSeverity.error)
            .map((d) => (d.code, d.subject)),
        [('service_mode_group_empty', 'OnlyServiced')],
      );

      final mixedDropTemplate = jsonEncode({
        'proxies': <Object?>[],
        'proxy-groups': [
          {
            'name': 'Mixed',
            'type': 'select',
            'proxies': ['VLESS-Alice_two-Main', 'TrustTunnel-Alice_one'],
          },
        ],
        'rules': ['MATCH,Mixed'],
      });
      final mixedEmpty = _compileFor(serviced, concordUser, mixedDropTemplate);
      expect(mixedEmpty.yaml, isNull);
      expect(
        mixedEmpty.diagnostics
            .where((d) => d.severity == DiagnosticSeverity.error)
            .map((d) => (d.code, d.subject)),
        [('core_excluded_group_empty', 'Mixed')],
      );
    },
  );

  test('TT-only workspace blocks concord with no_compatible_proxies', () {
    final ttOnly = VpnWorkspace(
      id: _workspaceId,
      users: [concordUser],
      ttEndpoints: [tt1],
      servers: {
        ttTarget(_serverOne): fullWorkspace.servers[ttTarget(_serverOne)]!,
      },
    );
    final result = _compileFor(ttOnly, concordUser, allProxiesTemplate);
    expect(result.hasBlockingErrors, isTrue);
    expect(result.yaml, isNull);
    expect(result.excludedProtocols, [ClientProtocol.trustTunnel]);
    expect(
      result.diagnostics
          .where((d) => d.severity == DiagnosticSeverity.error)
          .map((d) => d.code),
      contains('no_compatible_proxies'),
    );

    // Static incompatible proxy alone does not count as a compatible proxy.
    final staticTtTemplate = jsonEncode({
      'proxies': [
        {
          'name': 'StaticTT',
          'type': 'trusttunnel',
          'server': '192.0.2.1',
          'port': 443,
          'username': 'u',
          'password': 'p',
        },
      ],
      'proxy-groups': [
        {'name': 'ALL', 'type': 'select', 'include-all-proxies': true},
      ],
      'rules': ['MATCH,ALL'],
    });
    final staticOnly = _compileFor(ttOnly, concordUser, staticTtTemplate);
    expect(staticOnly.yaml, isNull);
    expect(
      staticOnly.diagnostics.map((d) => d.code),
      containsAll(['no_compatible_proxies', 'proxy_incompatible_with_core']),
    );
  });

  test('static trusttunnel proxy in template warns for concord only', () {
    final staticTemplate = jsonEncode({
      'proxies': [
        {
          'name': 'StaticTT',
          'type': 'trusttunnel',
          'server': '192.0.2.1',
          'port': 443,
          'username': 'u',
          'password': 'p',
        },
      ],
      'proxy-groups': [
        {'name': 'ALL', 'type': 'select', 'include-all-proxies': true},
      ],
      'rules': ['MATCH,ALL'],
    });
    final concord = _compileFor(fullWorkspace, concordUser, staticTemplate);
    expect(concord.hasBlockingErrors, isFalse);
    expect(
      concord.diagnostics
          .where((d) => d.code == 'proxy_incompatible_with_core')
          .map((d) => (d.severity, d.subject)),
      [(DiagnosticSeverity.warning, 'StaticTT')],
    );

    final mihomo = _compileFor(fullWorkspace, mihomoUser, staticTemplate);
    expect(
      mihomo.diagnostics.where((d) => d.code == 'proxy_incompatible_with_core'),
      isEmpty,
    );
  });
}
