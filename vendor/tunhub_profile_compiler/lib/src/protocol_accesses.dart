import 'package:tunhub_domain/tunhub_domain.dart';

import 'access_diagnostic.dart';
import 'adopted_proxy.dart';
import 'prepared_proxy.dart';
import 'proxy_name.dart';

/// Resolves confirmed client proxies for one [protocol] across active
/// resources of [workspace].
///
/// Server-level conflicts (`[conflictError]` and `vpn_adoption_*`) and
/// unconfirmed readbacks report via [onPending] (or throw when null) and keep
/// scanning the remaining resources so callers collect every blocking issue.
List<PreparedProxy> resolveProtocolAccesses<T extends VpnResource>({
  required VpnWorkspace workspace,
  required String userId,
  required ClientProtocol protocol,
  required String diagnosticProtocol,
  required String conflictError,
  required Map<String, Object?> Function(
    T resource,
    String proxyName,
    Map<dynamic, dynamic> observed,
    Map<dynamic, dynamic> client,
  )
  buildFields,
  Map<String, String> serverNames = const {},
  void Function(ProfileAccessException)? onPending,
  bool skipServiceMode = false,
  bool requireLoginMatch = false,
}) {
  final user = workspace.userById(userId);
  if (user == null || !user.enabled) return [];
  Map<String, String>? proxyNames;
  String resolveProxyName(String resourceId) {
    proxyNames ??= clientProxyNamesForUser(workspace, user, serverNames);
    final name = proxyNames![resourceId];
    if (name == null) {
      throw const ProfileAccessException('vpn_pending_resource', null);
    }
    return name;
  }

  final proxies = <PreparedProxy>[];
  for (final resource in workspace.resourcesFor(protocol).cast<T>()) {
    if (!resource.isClientActive) continue;
    if (skipServiceMode && workspace.inServiceMode(resource.serverId)) {
      continue;
    }
    final subject = accessDiagnosticSubject(
      diagnosticProtocol,
      resource.serverId,
      resource.name,
      serverNames,
    );
    final target = vpnTargetFor(protocol, resource.serverId);
    final server = workspace.servers[target];
    final serverError = server?['error'];
    if (serverError == 'vpn_identity') {
      reportPendingAccess(
        ProfileAccessException('vpn_pending_identity', subject),
        onPending,
      );
      continue;
    }
    if (serverError == conflictError ||
        (serverError is String && serverError.startsWith('vpn_adoption_'))) {
      reportPendingAccess(
        ProfileAccessException('vpn_pending_review', subject),
        onPending,
      );
      continue;
    }
    final candidates = (server?['observed'] as List? ?? const [])
        .whereType<Map>()
        .where(
          (o) =>
              o['id'] == resource.id &&
              o['workspaceId'] == workspace.resourceWorkspaceId(target),
        )
        .toList();
    final observed = candidates
        .where((o) => o['confirmed'] == true)
        .firstOrNull;
    if (observed == null) {
      reportPendingAccess(
        ProfileAccessException(
          pendingReadbackCode(candidates.firstOrNull),
          subject,
        ),
        onPending,
      );
      continue;
    }
    if (canonicalJson(observed['spec']) != canonicalJson(resource.spec)) {
      reportPendingAccess(
        ProfileAccessException('vpn_pending_settings', subject),
        onPending,
      );
      continue;
    }
    final adopted = resource.spec.containsKey('adoption');
    final client = (observed['clients'] as List? ?? const [])
        .whereType<Map>()
        .where(
          (c) =>
              c['id'] == userId &&
              c['enabled'] == true &&
              (!requireLoginMatch || adopted || c['username'] == user.login),
        )
        .firstOrNull;
    if (client == null) {
      reportPendingAccess(
        ProfileAccessException('vpn_pending_client', subject),
        onPending,
      );
      continue;
    }
    final name = resolveProxyName(resource.id);
    if (adopted) {
      proxies.add(
        adoptedProxy(
          workspace,
          userId,
          resource.spec,
          observed,
          client,
          serverNames,
          proxyName: name,
        ),
      );
      continue;
    }
    final proxy = PreparedProxy(
      identity: AccessIdentity(
        id: resource.id,
        userId: userId,
        active: true,
        confirmed: true,
      ),
      fields: buildFields(resource, name, observed, client),
    );
    proxy.validate();
    proxies.add(proxy);
  }
  return proxies;
}
