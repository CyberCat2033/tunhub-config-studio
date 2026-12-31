import 'package:tunhub_domain/tunhub_domain.dart';
import 'prepared_proxy.dart';
import 'access_diagnostic.dart';
import 'protocol_accesses.dart';

/// With [skipServiceMode], resources of servers in service mode are left out
/// before any access check, so their pending state never blocks a profile.
/// Proxy names are still computed over every resource.
List<PreparedProxy> awgUserAccesses(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
  void Function(ProfileAccessException)? onPending,
  bool skipServiceMode = false,
}) => resolveProtocolAccesses<AwgInterface>(
  workspace: workspace,
  userId: userId,
  protocol: ClientProtocol.amneziaWg,
  diagnosticProtocol: 'AmneziaWG',
  conflictError: 'awg_conflict',
  serverNames: serverNames,
  onPending: onPending,
  skipServiceMode: skipServiceMode,
  buildFields: (interface, name, observed, client) {
    final s = interface.spec;
    return {
      'name': name,
      'type': 'wireguard',
      'server': s['endpoint'],
      'port': s['externalPort'],
      'ip': client['address'],
      if (s['pool6'] != '') 'ipv6': client['address6'],
      'private-key': client['privateKey'],
      'public-key': observed['publicKey'],
      'pre-shared-key': client['presharedKey'],
      'udp': true,
      'mtu': s['mtu'],
      'persistent-keepalive': 0,
      'allowed-ips': ['0.0.0.0/0', if (s['pool6'] != '') '::/0'],
      'amnezia-wg-option': {
        'version': 3,
        ...Map<String, Object?>.from(s['options'] as Map),
        'header-protection-key': observed['headerProtectionKey'],
        for (var i = 1; i <= 4; i++) 'h$i': '$i',
      },
    };
  },
);
