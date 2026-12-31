import 'dart:convert';
import 'package:tunhub_domain/tunhub_domain.dart';
import 'package:crypto/crypto.dart';
import 'prepared_proxy.dart';
import 'access_diagnostic.dart';
import 'protocol_accesses.dart';

String vlessRevision(Map<String, Object?> payload) =>
    sha256.convert(utf8.encode(canonicalJson(payload))).toString();

/// Uses observed per-client credentials, never an administrator's panel access.
/// With [skipServiceMode], resources of servers in service mode are left out
/// before any access check, so their pending state never blocks a profile.
/// Proxy names are still computed over every resource.
List<PreparedProxy> vlessUserAccesses(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
  void Function(ProfileAccessException)? onPending,
  bool skipServiceMode = false,
}) => resolveProtocolAccesses<VlessInbound>(
  workspace: workspace,
  userId: userId,
  protocol: ClientProtocol.vless,
  diagnosticProtocol: 'VLESS',
  conflictError: 'vless_conflict',
  serverNames: serverNames,
  onPending: onPending,
  skipServiceMode: skipServiceMode,
  buildFields: (inbound, name, observation, binding) => vlessProxyFields(
    name: name,
    spec: inbound.spec,
    observation: observation,
    uuid: binding['uuid'] as String,
  ),
);

/// Mihomo fields of one VLESS access from the inbound [spec], its observed
/// REALITY keys and the client [uuid]. Profiles and the REALITY target check
/// (FR-SNI) build the same proxy.
Map<String, Object?> vlessProxyFields({
  required String name,
  required Map<String, Object?> spec,
  required Map<dynamic, dynamic> observation,
  required String uuid,
}) {
  final raw = spec['transport'] == 'raw';
  return <String, Object?>{
    'name': name,
    'type': 'vless',
    'server': spec['endpoint'],
    'port': spec['externalPort'],
    'uuid': uuid,
    'udp': true,
    'tls': true,
    'servername': spec['sni'],
    'client-fingerprint': spec['fingerprint'] ?? defaultClientFingerprint,
    'packet-encoding': 'xudp',
    'network': raw ? 'tcp' : 'xhttp',
    if (raw) 'flow': 'xtls-rprx-vision',
    if (spec['security'] == 'reality')
      'reality-opts': <String, Object?>{
        'public-key': observation['publicKey'],
        'short-id': observation['shortId'],
        'support-x25519mlkem768': true,
      },
    if (!raw)
      'xhttp-opts': <String, Object?>{
        'path': spec['path'],
        'host': spec['host'],
        'mode': spec['mode'],
        ...xhttpMihomoOptions(spec['xhttp'] as Map? ?? {}),
      },
  };
}
