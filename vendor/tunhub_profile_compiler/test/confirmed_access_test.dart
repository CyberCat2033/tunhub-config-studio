import 'package:tunhub_domain/tunhub_domain.dart';
import 'package:tunhub_profile_compiler/tunhub_profile_compiler.dart';
import 'package:test/test.dart';

const workspaceId = 'a1111111111111111111111111111111';
const userId = 'b2222222222222222222222222222222';
const serverId = 'server';

VpnUser get user => VpnUser(id: userId, login: 'alice', name: 'Alice');

Map<String, dynamic> serverRecord(
  String resourceId,
  Map<String, Object?> spec,
  Map<String, Object?> client,
) => {
  'pending': {'id': 'c3333333333333333333333333333333'},
  'error': 'vpn_connection',
  'observed': [
    {
      'id': resourceId,
      'workspaceId': workspaceId,
      'spec': spec,
      'confirmed': true,
      'publicKey': 'server-public-key',
      'shortId': '0123456789abcdef',
      'headerProtectionKey': 'header-protection-key',
      'clients': [client],
    },
  ],
};

void main() {
  test(
    'confirmed VLESS remains issuable while another server job is pending',
    () {
      final resource = VlessInbound(
        serverId: serverId,
        spec: {
          ...VlessInbound.defaults(),
          'id': 'd4444444444444444444444444444444',
          'name': 'VLESS',
          'endpoint': '203.0.113.1',
          'sni': 'example.com',
          'target': 'example.com:443',
        },
      );
      final workspace = VpnWorkspace(
        id: workspaceId,
        users: [user],
        inbounds: [resource],
        servers: {
          serverId: serverRecord(resource.id, resource.spec, {
            'id': userId,
            'enabled': true,
            'uuid': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          }),
        },
      );

      expect(vlessUserAccesses(workspace, userId), hasLength(1));
    },
  );

  test(
    'confirmed AWG remains issuable while another server job is pending',
    () {
      final resource = AwgInterface(
        serverId: serverId,
        spec: {
          'id': 'e5555555555555555555555555555555',
          'name': 'AWG',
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
      final workspace = VpnWorkspace(
        id: workspaceId,
        users: [user],
        awgInterfaces: [resource],
        servers: {
          awgTarget(serverId): serverRecord(resource.id, resource.spec, {
            'id': userId,
            'enabled': true,
            'address': '10.10.0.2',
            'privateKey': 'client-private-key',
            'presharedKey': 'client-preshared-key',
          }),
        },
      );

      final accesses = awgUserAccesses(workspace, userId);
      expect(accesses, hasLength(1));
      expect(accesses.single.fields['persistent-keepalive'], 0);
    },
  );

  test('confirmed TT remains issuable while another server job is pending', () {
    final resource = TrustTunnelEndpoint(
      serverId: serverId,
      spec: {
        'id': 'f6666666666666666666666666666666',
        'name': 'TT',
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
    final workspace = VpnWorkspace(
      id: workspaceId,
      users: [user],
      ttEndpoints: [resource],
      servers: {
        ttTarget(serverId): serverRecord(resource.id, resource.spec, {
          'id': userId,
          'enabled': true,
          'username': 'alice',
          'password': 'client-password',
        }),
      },
    );

    expect(ttUserAccesses(workspace, userId), hasLength(1));
  });

  test('a pending resource without exact readback still blocks issuance', () {
    final resource = VlessInbound(
      serverId: serverId,
      spec: {
        ...VlessInbound.defaults(),
        'id': '18888888888888888888888888888888',
        'name': 'VLESS',
        'endpoint': '203.0.113.1',
        'sni': 'example.com',
        'target': 'example.com:443',
      },
    );
    final changed = {...resource.spec, 'externalPort': 8443};
    final workspace = VpnWorkspace(
      id: workspaceId,
      users: [user],
      inbounds: [resource],
      servers: {
        serverId: serverRecord(resource.id, changed, {
          'id': userId,
          'enabled': true,
          'uuid': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        }),
      },
    );

    expect(
      () => vlessUserAccesses(workspace, userId),
      throwsA(
        isA<ProfileAccessException>()
            .having((error) => error.code, 'code', 'vpn_pending_settings')
            .having(
              (error) => error.subject,
              'subject',
              'VLESS · server · VLESS',
            ),
      ),
    );
  });

  test('pending callback reports every affected VLESS resource', () {
    final first = VlessInbound(
      serverId: serverId,
      spec: {
        ...VlessInbound.defaults(),
        'id': '18888888888888888888888888888888',
        'name': 'First',
        'endpoint': '203.0.113.1',
        'sni': 'example.com',
        'target': 'example.com:443',
      },
    );
    final second = VlessInbound(
      serverId: serverId,
      spec: {
        ...VlessInbound.defaults(),
        'id': '28888888888888888888888888888888',
        'name': 'Second',
        'endpoint': '203.0.113.2',
        'sni': 'example.com',
        'target': 'example.com:443',
      },
    );
    final issues = <ProfileAccessException>[];
    final accesses = vlessUserAccesses(
      VpnWorkspace(id: workspaceId, users: [user], inbounds: [first, second]),
      userId,
      serverNames: {serverId: 'NL'},
      onPending: issues.add,
    );

    expect(accesses, isEmpty);
    expect(issues.map((issue) => issue.code), [
      'vpn_pending_readback',
      'vpn_pending_readback',
    ]);
    expect(issues.map((issue) => issue.subject), [
      'VLESS · NL · First',
      'VLESS · NL · Second',
    ]);
  });

  test('a test client left on the server is named as the reason', () {
    final resource = VlessInbound(
      serverId: serverId,
      spec: {
        ...VlessInbound.defaults(),
        'id': '38888888888888888888888888888888',
        'name': 'Third',
        'endpoint': '203.0.113.3',
        'sni': 'example.com',
        'target': 'example.com:443',
      },
    );
    Map<String, Object?> observed(String? reason) => {
      'id': resource.id,
      'workspaceId': workspaceId,
      'spec': resource.spec,
      'confirmed': false,
      'reason': ?reason,
      'clients': <Object?>[],
    };
    for (final (reason, code) in [
      ('probe_client', 'vpn_pending_probe'),
      ('changed', 'vpn_pending_readback'),
      (null, 'vpn_pending_readback'),
    ]) {
      final issues = <ProfileAccessException>[];
      vlessUserAccesses(
        VpnWorkspace(
          id: workspaceId,
          users: [user],
          inbounds: [resource],
          servers: {
            serverId: {
              'observed': [observed(reason)],
            },
          },
        ),
        userId,
        onPending: issues.add,
      );
      expect(issues.single.code, code, reason: '$reason');
    }
    expect(pendingReadbackCode(null), 'vpn_pending_readback');
  });

  test(
    'AWG, TT, and Naive report conflict and probe readback via onPending and continue',
    () {
      AwgInterface makeAwg(String srv, String id, String name) => AwgInterface(
        serverId: srv,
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
      Map<String, Object?> tlsSpec(String id, String name) => {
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
      };

      final awgBad = makeAwg('s1', '1' * 32, 'AwgOne');
      final awgOk = makeAwg('s2', '2' * 32, 'AwgTwo');
      final ttBad = TrustTunnelEndpoint(
        serverId: 's1',
        spec: tlsSpec('3' * 32, 'TtOne'),
      );
      final ttOk = TrustTunnelEndpoint(
        serverId: 's2',
        spec: tlsSpec('4' * 32, 'TtTwo'),
      );
      final naiveBad = NaiveEndpoint(
        serverId: 's1',
        spec: tlsSpec('5' * 32, 'NaiveOne'),
      );
      final naiveOk = NaiveEndpoint(
        serverId: 's2',
        spec: tlsSpec('6' * 32, 'NaiveTwo'),
      );

      final ws = VpnWorkspace(
        id: workspaceId,
        users: [user],
        awgInterfaces: [awgBad, awgOk],
        ttEndpoints: [ttBad, ttOk],
        naiveEndpoints: [naiveBad, naiveOk],
        servers: {
          awgTarget('s1'): {'error': 'awg_conflict'},
          awgTarget('s2'): serverRecord(awgOk.id, awgOk.spec, {
            'id': userId,
            'enabled': true,
            'address': '10.10.0.2',
            'privateKey': 'client-private-key',
            'presharedKey': 'client-preshared-key',
          }),
          ttTarget('s1'): {'error': 'tt_conflict'},
          ttTarget('s2'): serverRecord(ttOk.id, ttOk.spec, {
            'id': userId,
            'enabled': true,
            'username': 'alice',
            'password': 'client-password',
          }),
          naiveTarget('s1'): {'error': 'naive_conflict'},
          naiveTarget('s2'): serverRecord(naiveOk.id, naiveOk.spec, {
            'id': userId,
            'enabled': true,
            'username': 'alice',
            'password': 'client-password',
          }),
        },
      );

      final names = {'s1': 'Broken', 's2': 'Healthy'};
      final awgIssues = <ProfileAccessException>[];
      expect(
        awgUserAccesses(
          ws,
          userId,
          serverNames: names,
          onPending: awgIssues.add,
        ),
        hasLength(1),
      );
      expect(awgIssues.single.code, 'vpn_pending_review');
      expect(awgIssues.single.subject, 'AmneziaWG · Broken · AwgOne');

      final ttIssues = <ProfileAccessException>[];
      expect(
        ttUserAccesses(ws, userId, serverNames: names, onPending: ttIssues.add),
        hasLength(1),
      );
      expect(ttIssues.single.code, 'vpn_pending_review');
      expect(ttIssues.single.subject, 'TrustTunnel · Broken · TtOne');

      final naiveIssues = <ProfileAccessException>[];
      expect(
        naiveUserAccesses(
          ws,
          userId,
          serverNames: names,
          onPending: naiveIssues.add,
        ),
        hasLength(1),
      );
      expect(naiveIssues.single.code, 'vpn_pending_review');
      expect(naiveIssues.single.subject, 'NaiveProxy · Broken · NaiveOne');

      // Without onPending, conflicts still throw ProfileAccessException.
      for (final call in [
        () => awgUserAccesses(ws, userId, serverNames: names),
        () => ttUserAccesses(ws, userId, serverNames: names),
        () => naiveUserAccesses(ws, userId, serverNames: names),
      ]) {
        expect(
          call,
          throwsA(
            isA<ProfileAccessException>().having(
              (e) => e.code,
              'code',
              'vpn_pending_review',
            ),
          ),
        );
      }

      // Unconfirmed readback with reason=probe_client reports vpn_pending_probe.
      final probeWs = VpnWorkspace(
        id: workspaceId,
        users: [user],
        awgInterfaces: [awgBad],
        ttEndpoints: [ttBad],
        naiveEndpoints: [naiveBad],
        servers: {
          awgTarget('s1'): {
            'observed': [
              {
                'id': awgBad.id,
                'workspaceId': workspaceId,
                'spec': awgBad.spec,
                'confirmed': false,
                'reason': 'probe_client',
                'clients': <Object?>[],
              },
            ],
          },
          ttTarget('s1'): {
            'observed': [
              {
                'id': ttBad.id,
                'workspaceId': workspaceId,
                'spec': ttBad.spec,
                'confirmed': false,
                'reason': 'probe_client',
                'clients': <Object?>[],
              },
            ],
          },
          naiveTarget('s1'): {
            'observed': [
              {
                'id': naiveBad.id,
                'workspaceId': workspaceId,
                'spec': naiveBad.spec,
                'confirmed': false,
                'reason': 'probe_client',
                'clients': <Object?>[],
              },
            ],
          },
        },
      );
      for (final run in [
        (void Function(ProfileAccessException) cb) =>
            awgUserAccesses(probeWs, userId, onPending: cb),
        (void Function(ProfileAccessException) cb) =>
            ttUserAccesses(probeWs, userId, onPending: cb),
        (void Function(ProfileAccessException) cb) =>
            naiveUserAccesses(probeWs, userId, onPending: cb),
      ]) {
        final issues = <ProfileAccessException>[];
        run(issues.add);
        expect(issues.single.code, 'vpn_pending_probe');
      }
    },
  );

  test(
    'proxy names stay deterministic with duplicates, internal VLESS, and service mode',
    () {
      VlessInbound makeVless(
        String srv,
        String id,
        String name, {
        bool internal = false,
      }) => VlessInbound(
        serverId: srv,
        spec: {
          ...VlessInbound.defaults(),
          'id': id,
          'name': name,
          'endpoint': '203.0.113.1',
          'sni': 'example.com',
          'target': 'example.com:443',
          if (internal) 'internal': true,
        },
      );
      Map<String, Object?> tlsSpec(String id, String name) => {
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
      };

      final v1 = makeVless('s1', '1' * 32, 'Edge');
      final v2 = makeVless('s2', '2' * 32, 'Edge');
      final vInternal = makeVless('s1', '3' * 32, 'Relay', internal: true);
      final tt = TrustTunnelEndpoint(
        serverId: 's1',
        spec: tlsSpec('4' * 32, 'TT'),
      );
      final naive = NaiveEndpoint(
        serverId: 's2',
        spec: tlsSpec('5' * 32, 'Naive'),
      );
      final ws = VpnWorkspace(
        id: workspaceId,
        users: [user],
        inbounds: [v1, v2, vInternal],
        ttEndpoints: [tt],
        naiveEndpoints: [naive],
        servers: {
          's1': serverRecord(v1.id, v1.spec, {
            'id': userId,
            'enabled': true,
            'uuid': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          }),
          's2': serverRecord(v2.id, v2.spec, {
            'id': userId,
            'enabled': true,
            'uuid': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          }),
        },
        serviceMode: {
          's2': ServerServiceMode(
            state: ServerServiceState.active,
            since: DateTime.utc(2026, 12, 25),
          ),
        },
      );

      // Both servers share display name "EU": duplicate VLESS name gets _2.
      final names = {'s1': 'EU', 's2': 'EU'};
      final accesses = vlessUserAccesses(ws, userId, serverNames: names);
      expect(accesses.map((a) => a.name), [
        'VLESS-Alice_EU-Edge',
        'VLESS-Alice_EU-Edge_2',
      ]);
      expect(serviceModeProxyNames(ws, userId, serverNames: names), {
        'VLESS-Alice_EU-Edge_2',
        'Naive-Alice_EU',
      });
      // Naive is on s2 (in service mode), so not core-excluded for mihomo.
      expect(coreExcludedProxyNames(ws, userId, serverNames: names), isEmpty);
      expect(excludedProtocolsForUser(ws, user), isEmpty);
    },
  );
}
