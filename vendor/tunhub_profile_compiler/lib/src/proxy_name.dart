import 'package:tunhub_domain/tunhub_domain.dart';
import 'access_diagnostic.dart';

/// Computes deterministic proxy names for every active client resource of
/// [workspace] for [user] in a single sorted pass.
Map<String, String> clientProxyNamesForUser(
  VpnWorkspace workspace,
  VpnUser user,
  Map<String, String> serverNames,
) {
  final nodes = workspace.activeClientResources().toList()
    ..sort((a, b) => a.resource.id.compareTo(b.resource.id));
  final multipleVless =
      nodes.where((node) => node.protocol == ClientProtocol.vless).length > 1;

  String baseName(({ClientProtocol protocol, VpnResource resource}) node) {
    final serverName = serverNames[node.resource.serverId]?.trim();
    final server = serverName?.isNotEmpty == true
        ? serverName!
        : node.resource.serverId;
    final inbound = multipleVless && node.protocol == ClientProtocol.vless
        ? '-${node.resource.name}'
        : '';
    return '${node.protocol.proxyNamePrefix}-${user.name}_$server$inbound';
  }

  final natural = {for (final node in nodes) baseName(node)};
  final used = <String>{};
  final names = <String, String>{};
  for (final node in nodes) {
    final base = baseName(node);
    var name = base, suffix = 2;
    while (used.contains(name)) {
      do {
        name = '${base}_${suffix++}';
      } while (natural.contains(name));
    }
    used.add(name);
    names[node.resource.id] = name;
  }
  return names;
}

/// Human-readable Protocol-ClientName_ServerName names.
///
/// When a client has multiple VLESS inbounds, their inbound names are appended
/// after the server name. Exact duplicates receive a stable numeric suffix
/// because Mihomo requires every proxy name to be unique.
String clientProxyName(
  VpnWorkspace workspace,
  String userId,
  String resourceId,
  Map<String, String> serverNames,
) {
  final user = workspace.users.singleWhere((u) => u.id == userId);
  final name = clientProxyNamesForUser(
    workspace,
    user,
    serverNames,
  )[resourceId];
  if (name == null) {
    throw const ProfileAccessException('vpn_pending_resource', null);
  }
  return name;
}

/// The names [userId]'s active (non-service-mode) proxies would have when
/// their protocol is not supported by the user's [ProfileCore].
Set<String> coreExcludedProxyNames(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
}) {
  final user = workspace.userById(userId);
  if (user == null) return const {};
  final excludedIds = [
    for (final entry in workspace.activeClientResources(skipServiceMode: true))
      if (!user.core.supports(entry.protocol)) entry.resource.id,
  ];
  if (excludedIds.isEmpty) return const {};
  final names = clientProxyNamesForUser(workspace, user, serverNames);
  return {for (final id in excludedIds) names[id]!};
}

/// Protocols that have active (non-service-mode) resources in [workspace]
/// but are not supported by [user]'s [ProfileCore], in deterministic order.
List<ClientProtocol> excludedProtocolsForUser(
  VpnWorkspace workspace,
  VpnUser user,
) {
  final excluded = {
    for (final entry in workspace.activeClientResources(skipServiceMode: true))
      if (!user.core.supports(entry.protocol)) entry.protocol,
  };
  if (excluded.isEmpty) return const [];
  return [
    for (final p in ClientProtocol.values)
      if (excluded.contains(p)) p,
  ];
}

/// The names [userId]'s proxies on servers in service mode would have. Those
/// resources are left out of the profile; a template group listing one of
/// them drops the reference (`hiddenProxies` of the profile compiler).
Set<String> serviceModeProxyNames(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
}) {
  if (workspace.serviceMode.isEmpty) return const {};
  final user = workspace.userById(userId);
  if (user == null) return const {};
  final hiddenIds = [
    for (final entry in workspace.activeClientResources())
      if (workspace.inServiceMode(entry.resource.serverId)) entry.resource.id,
  ];
  if (hiddenIds.isEmpty) return const {};
  final names = clientProxyNamesForUser(workspace, user, serverNames);
  return {for (final id in hiddenIds) names[id]!};
}
