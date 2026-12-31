import 'dart:convert';
import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  final workspaceId = '1' * 32;
  final userId = 'a' * 32;

  Matcher invalid(String code) =>
      throwsA(isA<FormatException>().having((e) => e.message, 'message', code));

  group('ProfileCore', () {
    test('supports expected protocols and exposes wireName', () {
      expect(ProfileCore.mihomo.wireName, 'mihomo');
      expect(ProfileCore.concord.wireName, 'concord');
      expect(ProfileCore.mihomo.supportedProtocols, {
        ClientProtocol.vless,
        ClientProtocol.amneziaWg,
        ClientProtocol.trustTunnel,
      });
      expect(ProfileCore.concord.supportedProtocols, {
        ClientProtocol.vless,
        ClientProtocol.amneziaWg,
        ClientProtocol.naive,
      });
      expect(ProfileCore.mihomo.supports(ClientProtocol.trustTunnel), isTrue);
      expect(ProfileCore.concord.supports(ClientProtocol.trustTunnel), isFalse);
      expect(ProfileCore.mihomo.supports(ClientProtocol.naive), isFalse);
      expect(ProfileCore.concord.supports(ClientProtocol.naive), isTrue);
      expect(ProfileCore.concord.supports(ClientProtocol.vless), isTrue);
      expect(ProfileCore.concord.supports(ClientProtocol.amneziaWg), isTrue);
    });

    test('fromJson defaults null to mihomo and rejects invalid values', () {
      expect(ProfileCore.fromJson(null), ProfileCore.mihomo);
      expect(ProfileCore.fromJson('mihomo'), ProfileCore.mihomo);
      expect(ProfileCore.fromJson('concord'), ProfileCore.concord);
      for (final raw in <Object?>['', 'xray', 'MIHOMO', 1, true, const []]) {
        expect(() => ProfileCore.fromJson(raw), invalid('vpn_user_invalid'));
      }
    });
  });

  group('VpnUser core', () {
    test('round-trips and omits core for mihomo', () {
      final defaultUser = VpnUser(id: userId, login: 'alice', name: 'Alice');
      expect(defaultUser.core, ProfileCore.mihomo);
      expect(defaultUser.toJson().containsKey('core'), isFalse);
      expect(VpnUser.fromJson(defaultUser.toJson()).core, ProfileCore.mihomo);

      final concordUser = defaultUser.copyWith(core: ProfileCore.concord);
      expect(concordUser.core, ProfileCore.concord);
      expect(concordUser.toJson()['core'], 'concord');
      expect(VpnUser.fromJson(concordUser.toJson()).core, ProfileCore.concord);

      expect(concordUser.copyWith(name: 'Alice 2').core, ProfileCore.concord);
      expect(
        concordUser
            .copyWith(core: ProfileCore.mihomo)
            .toJson()
            .containsKey('core'),
        isFalse,
      );
    });

    test('rejects invalid core on decode', () {
      final json = VpnUser(id: userId, login: 'alice', name: 'Alice').toJson();
      expect(
        () => VpnUser.fromJson({...json, 'core': 'unknown'}),
        invalid('vpn_user_invalid'),
      );
    });
  });

  group('VpnWorkspace version 7', () {
    VpnUser user(ProfileCore core) =>
        VpnUser(id: userId, login: 'alice', name: 'Alice', core: core);

    test('keeps existing versions for all-mihomo workspaces', () {
      final plain = VpnWorkspace(
        id: workspaceId,
        users: [user(ProfileCore.mihomo)],
      );
      expect((jsonDecode(plain.encode()) as Map)['version'], 3);

      final deleted = VpnUser(
        id: userId,
        login: 'alice',
        name: 'Alice',
        enabled: false,
        deletion: {
          'version': 1,
          'id': '2' * 32,
          'targets': {
            'srv': {'status': 'waiting'},
          },
        },
      );
      expect(
        (jsonDecode(VpnWorkspace(id: workspaceId, users: [deleted]).encode())
            as Map)['version'],
        4,
      );

      final abandoned = deleted.copyWith(
        deletion: {
          'version': 1,
          'id': '2' * 32,
          'targets': {
            'srv': {'status': 'abandoned'},
          },
        },
      );
      expect(
        (jsonDecode(VpnWorkspace(id: workspaceId, users: [abandoned]).encode())
            as Map)['version'],
        5,
      );

      final serviced = plain.copy(
        serviceMode: {
          'srv': ServerServiceMode.fromJson({
            'version': 1,
            'state': 'active',
            'since': '2026-12-23T00:00:00.000Z',
          }),
        },
      );
      expect((jsonDecode(serviced.encode()) as Map)['version'], 6);
    });

    test('encodes version 7 with concord user and decodes v7', () {
      final ws = VpnWorkspace(
        id: workspaceId,
        users: [user(ProfileCore.concord)],
      );
      final encoded = ws.encode();
      expect((jsonDecode(encoded) as Map)['version'], 7);
      final decoded = VpnWorkspace.decode(encoded);
      expect(decoded.users.single.core, ProfileCore.concord);

      final withServiceMode = ws.copy(
        serviceMode: {
          'srv': ServerServiceMode.fromJson({
            'version': 1,
            'state': 'active',
            'since': '2026-12-23T00:00:00.000Z',
          }),
        },
      );
      expect((jsonDecode(withServiceMode.encode()) as Map)['version'], 7);
      expect(
        () => VpnWorkspace.decode(
          jsonEncode({
            'version': 9,
            'id': workspaceId,
            'users': <Object?>[],
            'inbounds': <Object?>[],
            'servers': <String, Object?>{},
          }),
        ),
        invalid('vpn_version'),
      );
    });
  });

  group('CoreConfigCheck core', () {
    test('defaults to mihomo and preserves explicit concord', () {
      final now = DateTime.utc(2026, 12, 23);
      final defaultCheck = CoreConfigCheck(
        status: CoreConfigStatus.valid,
        code: 'ok',
        profileHash: 'h1',
        checkedAt: now,
      );
      expect(defaultCheck.core, ProfileCore.mihomo);

      final concordCheck = CoreConfigCheck(
        status: CoreConfigStatus.valid,
        code: 'ok',
        profileHash: 'h2',
        checkedAt: now,
        core: ProfileCore.concord,
      );
      expect(concordCheck.core, ProfileCore.concord);

      CoreConfigValidator? resolve(ProfileCore core) => null;
      final CoreValidatorResolver resolver = resolve;
      expect(resolver(ProfileCore.concord), isNull);
    });
  });
}
