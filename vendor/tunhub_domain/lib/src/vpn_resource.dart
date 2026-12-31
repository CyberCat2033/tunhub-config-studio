import 'profile_core.dart';

/// Common contract for client-facing VPN resources across all protocols
/// (VLESS, AmneziaWG, TrustTunnel, NaiveProxy).
abstract interface class VpnResource {
  String get serverId;
  Map<String, Object?> get spec;
  String get id;
  String get name;
  bool get enabled;
  bool get deleted;

  /// Whether this resource is active for client profile compilation.
  /// VLESS also excludes internal relay inbounds.
  bool get isClientActive;

  Map<String, Object?> toJson();
}

/// Protocol targets share the durable workspace coordinator while retaining
/// independent observations and operation IDs for each backend.
String awgTarget(String serverId) =>
    ClientProtocol.amneziaWg.targetFor(serverId);
bool isAwgTarget(String target) =>
    target.startsWith(ClientProtocol.amneziaWg.targetPrefix);

String ttTarget(String serverId) =>
    ClientProtocol.trustTunnel.targetFor(serverId);
bool isTtTarget(String target) =>
    target.startsWith(ClientProtocol.trustTunnel.targetPrefix);

String naiveTarget(String serverId) => ClientProtocol.naive.targetFor(serverId);
bool isNaiveTarget(String target) =>
    target.startsWith(ClientProtocol.naive.targetPrefix);

/// Target key for [protocol] on physical [serverId] (`<id>`, `awg/<id>`,
/// `tt/<id>`, or `naive/<id>`).
String vpnTargetFor(ClientProtocol protocol, String serverId) =>
    protocol.targetFor(serverId);

/// All protocol target keys for physical [serverId].
List<String> allVpnTargetsFor(String serverId) => [
  for (final protocol in ClientProtocol.values) protocol.targetFor(serverId),
];

/// Protocol encoded by a workspace [target] key.
ClientProtocol clientProtocolOfTarget(String target) {
  for (final protocol in ClientProtocol.values) {
    if (protocol.targetPrefix.isNotEmpty &&
        target.startsWith(protocol.targetPrefix)) {
      return protocol;
    }
  }
  return ClientProtocol.vless;
}

/// Extracts the physical server id from a workspace [target] key.
String vpnServerId(String target) {
  final prefix = clientProtocolOfTarget(target).targetPrefix;
  return prefix.isEmpty ? target : target.substring(prefix.length);
}
