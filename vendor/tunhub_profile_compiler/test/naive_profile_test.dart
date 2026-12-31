import 'dart:convert';
import 'dart:io';

import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';
import 'package:tunhub_profile_compiler/tunhub_profile_compiler.dart';
import 'package:yaml/yaml.dart';

const _workspaceId = 'a1111111111111111111111111111111';
const _serverOne = 'one';
const _serverTwo = 'two';
const _mihomoUserId = 'b2222222222222222222222222222222';
const _concordUserId = 'c3333333333333333333333333333333';

NaiveEndpoint _naive(
  String server,
  String id,
  String name, {
  bool quic = true,
  bool enabled = true,
  bool deleted = false,
}) => NaiveEndpoint(
  serverId: server,
  spec: {
    'id': id,
    'name': name,
    'enabled': enabled,
    'deleted': deleted,
    'listen': '127.0.0.1',
    'port': 8443,
    'endpoint': '203.0.113.10',
    'externalPort': 443,
    'domain': 'naive.example.com',
    'certificateId': '07777777777777777777777777777777',
    'quic': quic,
    'ipv6': false,
    'allowPrivate': false,
    'outbound': 'direct',
    'socksAddress': '127.0.0.1:1080',
    'rotation': 0,
  },
);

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

Map<String, dynamic> _observed(
  String id,
  Map<String, Object?> spec,
  List<VpnUser> users,
  Map<String, Object?> Function(VpnUser user) client, {
  bool confirmed = true,
  Map<String, Object?>? front,
}) => {
  'id': id,
  'workspaceId': _workspaceId,
  'spec': spec,
  'confirmed': confirmed,
  'front': ?front,
  'clients': [for (final u in users) client(u)],
};

List<PreparedProxy> _accessesFor(VpnWorkspace workspace, VpnUser user) => [
  if (user.core.supports(ClientProtocol.vless))
    ...vlessUserAccesses(workspace, user.id, skipServiceMode: true),
  if (user.core.supports(ClientProtocol.amneziaWg))
    ...awgUserAccesses(workspace, user.id, skipServiceMode: true),
  if (user.core.supports(ClientProtocol.trustTunnel))
    ...ttUserAccesses(workspace, user.id, skipServiceMode: true),
  if (user.core.supports(ClientProtocol.naive))
    ...naiveUserAccesses(workspace, user.id, skipServiceMode: true),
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

void main() {
  final defaultTemplate = File(
    '../../apps/manager/assets/templates/default.yml',
  ).readAsStringSync();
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
  final users = [mihomoUser, concordUser];
  final vless1 = _vless(_serverOne, '1' * 32, 'Main');
  final awg1 = _awg(_serverOne, '2' * 32, 'AWG');
  final naiveFront = _naive(_serverOne, '3' * 32, 'Front', quic: true);
  final naiveDirect = _naive(_serverTwo, '4' * 32, 'Direct', quic: true);

  Map<String, dynamic> naiveClient(VpnUser u) => {
    'id': u.id,
    'enabled': true,
    'username': u.login,
    'password': 'client-password',
  };

  final workspace = VpnWorkspace(
    id: _workspaceId,
    users: users,
    inbounds: [vless1],
    awgInterfaces: [awg1],
    naiveEndpoints: [naiveFront, naiveDirect],
    servers: {
      _serverOne: {
        'observed': [
          {
            ..._observed(
              vless1.id,
              vless1.spec,
              users,
              (u) => {
                'id': u.id,
                'enabled': true,
                'uuid': 'aaaaaaaa-aaaa-4aaa-8aaa-${u.id.substring(0, 12)}',
              },
            ),
            'publicKey': 'server-public-key',
            'shortId': '0123456789abcdef',
          },
        ],
      },
      awgTarget(_serverOne): {
        'observed': [
          {
            ..._observed(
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
            'publicKey': 'server-public-key',
            'headerProtectionKey': 'header-key',
          },
        ],
      },
      naiveTarget(_serverOne): {
        'observed': [
          _observed(
            naiveFront.id,
            naiveFront.spec,
            users,
            naiveClient,
            front: const {'port': 443},
          ),
        ],
      },
      naiveTarget(_serverTwo): {
        'observed': [
          _observed(naiveDirect.id, naiveDirect.spec, users, naiveClient),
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

  test(
    'compiles NaiveProxy for concord with exact field order and Fast_Nodes',
    () {
      final result = _compileFor(workspace, concordUser, defaultTemplate);
      expect(result.hasBlockingErrors, isFalse);
      expect(result.diagnostics, isEmpty);
      expect(result.excludedProtocols, isEmpty);

      final doc = loadYaml(result.yaml!) as YamlMap;
      final proxies = (doc['proxies'] as YamlList).cast<YamlMap>();
      final frontProxy = proxies.singleWhere(
        (p) => p['name'] == 'Naive-Alice_one',
      );
      final directProxy = proxies.singleWhere(
        (p) => p['name'] == 'Naive-Alice_two',
      );

      expect(frontProxy.keys.toList(), [
        'name',
        'type',
        'server',
        'port',
        'username',
        'password',
        'sni',
        'udp',
        'udp-over-tcp',
        'quic',
      ]);
      expect(frontProxy['type'], 'naive');
      expect(frontProxy['server'], '203.0.113.10');
      expect(frontProxy['port'], 443);
      expect(frontProxy['username'], 'alice_c');
      expect(frontProxy['password'], 'client-password');
      expect(frontProxy['sni'], 'naive.example.com');
      expect(frontProxy['udp'], isTrue);
      expect(frontProxy['udp-over-tcp'], isTrue);
      expect(frontProxy['quic'], isFalse);
      expect(directProxy['quic'], isTrue);
      expect(frontProxy.containsKey('client-fingerprint'), isFalse);
      expect(frontProxy.containsKey('alpn'), isFalse);
      expect(frontProxy.containsKey('skip-cert-verify'), isFalse);

      final groups = {for (final g in result.groups) g.name: g};
      expect(
        groups['Fast_Nodes']!.members,
        containsAll(['Naive-Alice_one', 'Naive-Alice_two']),
      );
      expect(groups['AmneziaWG']!.members, isNot(contains('Naive-Alice_one')));

      final accesses = naiveUserAccesses(workspace, concordUser.id);
      expect(accesses.first.typeLabel, 'Naive');
    },
  );

  test(
    'excludes NaiveProxy for mihomo and keeps VLESS/AWG names identical',
    () {
      expect(coreExcludedProxyNames(workspace, mihomoUser.id), {
        'Naive-Alice_one',
        'Naive-Alice_two',
      });
      expect(excludedProtocolsForUser(workspace, mihomoUser), [
        ClientProtocol.naive,
      ]);

      final mihomo = _compileFor(workspace, mihomoUser, allProxiesTemplate);
      final concord = _compileFor(workspace, concordUser, allProxiesTemplate);
      expect(mihomo.hasBlockingErrors, isFalse);
      expect(mihomo.excludedProtocols, [ClientProtocol.naive]);

      final mihomoNames = _proxyNames(mihomo.yaml!);
      final concordNames = _proxyNames(concord.yaml!);
      expect(mihomoNames, isNot(contains('Naive-Alice_one')));
      expect(mihomoNames, isNot(contains('Naive-Alice_two')));
      expect(
        mihomoNames,
        concordNames.where((n) => !n.startsWith('Naive-')).toList(),
      );
    },
  );

  test('naive-only workspace blocks mihomo with no_compatible_proxies', () {
    final naiveOnly = VpnWorkspace(
      id: _workspaceId,
      users: [mihomoUser],
      naiveEndpoints: [naiveDirect],
      servers: {
        naiveTarget(_serverTwo): workspace.servers[naiveTarget(_serverTwo)]!,
      },
    );
    final result = _compileFor(naiveOnly, mihomoUser, allProxiesTemplate);
    expect(result.hasBlockingErrors, isTrue);
    expect(result.yaml, isNull);
    expect(result.excludedProtocols, [ClientProtocol.naive]);
    expect(
      result.diagnostics
          .where((d) => d.severity == DiagnosticSeverity.error)
          .map((d) => d.code),
      contains('no_compatible_proxies'),
    );

    final staticNaiveTemplate = jsonEncode({
      'proxies': [
        {
          'name': 'StaticNaive',
          'type': 'naive',
          'server': '192.0.2.1',
          'port': 443,
          'username': 'u',
          'password': 'p',
          'sni': 'naive.example.com',
        },
      ],
      'proxy-groups': [
        {'name': 'ALL', 'type': 'select', 'include-all-proxies': true},
      ],
      'rules': ['MATCH,ALL'],
    });
    final staticOnly = _compileFor(naiveOnly, mihomoUser, staticNaiveTemplate);
    expect(staticOnly.yaml, isNull);
    expect(
      staticOnly.diagnostics.map((d) => d.code),
      containsAll(['no_compatible_proxies', 'proxy_incompatible_with_core']),
    );
  });

  test('static naive proxy in template warns for mihomo only', () {
    final staticTemplate = jsonEncode({
      'proxies': [
        {
          'name': 'StaticNaive',
          'type': 'naive',
          'server': '192.0.2.1',
          'port': 443,
          'username': 'u',
          'password': 'p',
          'sni': 'naive.example.com',
        },
      ],
      'proxy-groups': [
        {'name': 'ALL', 'type': 'select', 'include-all-proxies': true},
      ],
      'rules': ['MATCH,ALL'],
    });
    final mihomo = _compileFor(workspace, mihomoUser, staticTemplate);
    expect(mihomo.hasBlockingErrors, isFalse);
    expect(
      mihomo.diagnostics
          .where((d) => d.code == 'proxy_incompatible_with_core')
          .map((d) => (d.severity, d.subject)),
      [(DiagnosticSeverity.warning, 'StaticNaive')],
    );

    final concord = _compileFor(workspace, concordUser, staticTemplate);
    expect(
      concord.diagnostics.where(
        (d) => d.code == 'proxy_incompatible_with_core',
      ),
      isEmpty,
    );
  });

  test(
    'naiveUserAccesses reports pending, unconfirmed, and conflict states',
    () {
      VpnWorkspace withServer(Map<String, dynamic> server) => VpnWorkspace(
        id: _workspaceId,
        users: [concordUser],
        naiveEndpoints: [naiveDirect],
        servers: {naiveTarget(_serverTwo): server},
      );

      expect(
        () => naiveUserAccesses(
          withServer({'error': 'vpn_identity'}),
          concordUser.id,
        ),
        throwsA(
          isA<ProfileAccessException>()
              .having((e) => e.code, 'code', 'vpn_pending_identity')
              .having((e) => e.subject, 'subject', 'NaiveProxy · two · Direct'),
        ),
      );

      expect(
        () => naiveUserAccesses(
          withServer({'error': 'naive_conflict'}),
          concordUser.id,
        ),
        throwsA(
          isA<ProfileAccessException>()
              .having((e) => e.code, 'code', 'vpn_pending_review')
              .having((e) => e.subject, 'subject', 'NaiveProxy · two · Direct'),
        ),
      );

      expect(
        () => naiveUserAccesses(
          withServer({
            'observed': [
              _observed(
                naiveDirect.id,
                naiveDirect.spec,
                [concordUser],
                naiveClient,
                confirmed: false,
              ),
            ],
          }),
          concordUser.id,
        ),
        throwsA(
          isA<ProfileAccessException>().having(
            (e) => e.code,
            'code',
            'vpn_pending_readback',
          ),
        ),
      );

      expect(
        () => naiveUserAccesses(
          withServer({
            'observed': [
              _observed(
                naiveDirect.id,
                {...naiveDirect.spec, 'externalPort': 8443},
                [concordUser],
                naiveClient,
              ),
            ],
          }),
          concordUser.id,
        ),
        throwsA(
          isA<ProfileAccessException>().having(
            (e) => e.code,
            'code',
            'vpn_pending_settings',
          ),
        ),
      );

      expect(
        () => naiveUserAccesses(
          withServer({
            'observed': [
              _observed(
                naiveDirect.id,
                naiveDirect.spec,
                [concordUser],
                (u) => {
                  'id': u.id,
                  'enabled': true,
                  'username': 'wrong_login',
                  'password': 'client-password',
                },
              ),
            ],
          }),
          concordUser.id,
        ),
        throwsA(
          isA<ProfileAccessException>().having(
            (e) => e.code,
            'code',
            'vpn_pending_client',
          ),
        ),
      );

      final disabled = VpnWorkspace(
        id: _workspaceId,
        users: [
          VpnUser(
            id: _concordUserId,
            login: 'alice_c',
            name: 'Alice',
            enabled: false,
            core: ProfileCore.concord,
          ),
        ],
        naiveEndpoints: [naiveDirect],
        servers: {
          naiveTarget(_serverTwo): workspace.servers[naiveTarget(_serverTwo)]!,
        },
      );
      expect(naiveUserAccesses(disabled, concordUser.id), isEmpty);
    },
  );

  test('PreparedProxy validates required naive fields', () {
    for (final missing in ['username', 'password', 'sni']) {
      final fields = <String, Object?>{
        'name': 'Naive-one',
        'type': 'naive',
        'server': '203.0.113.10',
        'port': 443,
        'username': 'alice',
        'password': 'secret',
        'sni': 'naive.example.com',
      }..remove(missing);
      final proxy = PreparedProxy(
        identity: const AccessIdentity(
          id: 'id',
          userId: _concordUserId,
          active: true,
          confirmed: true,
        ),
        fields: fields,
      );
      expect(
        proxy.validate,
        throwsA(
          isA<FormatException>().having(
            (e) => e.message,
            'code',
            'missing_naive_credentials',
          ),
        ),
        reason: missing,
      );
    }
  });

  test(
    'serviceModeProxyNames includes naive endpoints on serviced servers',
    () {
      final serviced = workspace.copy(
        serviceMode: {
          _serverTwo: ServerServiceMode(
            state: ServerServiceState.active,
            since: DateTime.utc(2026, 12, 25),
          ),
        },
      );
      expect(serviceModeProxyNames(serviced, concordUser.id), {
        'Naive-Alice_two',
      });
      expect(coreExcludedProxyNames(serviced, mihomoUser.id), {
        'Naive-Alice_one',
      });
      final pending = <ProfileAccessException>[];
      final accesses = naiveUserAccesses(
        serviced,
        concordUser.id,
        onPending: pending.add,
        skipServiceMode: true,
      );
      expect(pending, isEmpty);
      expect(accesses.map((a) => a.name), ['Naive-Alice_one']);
    },
  );
}
