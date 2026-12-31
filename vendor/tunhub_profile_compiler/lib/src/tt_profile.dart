import 'package:tunhub_domain/tunhub_domain.dart';
import 'prepared_proxy.dart';
import 'access_diagnostic.dart';
import 'protocol_accesses.dart';

/// With [skipServiceMode], resources of servers in service mode are left out
/// before any access check, so their pending state never blocks a profile.
/// Proxy names are still computed over every resource.
List<PreparedProxy> ttUserAccesses(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
  void Function(ProfileAccessException)? onPending,
  bool skipServiceMode = false,
}) => resolveProtocolAccesses<TrustTunnelEndpoint>(
  workspace: workspace,
  userId: userId,
  protocol: ClientProtocol.trustTunnel,
  diagnosticProtocol: 'TrustTunnel',
  conflictError: 'tt_conflict',
  serverNames: serverNames,
  onPending: onPending,
  skipServiceMode: skipServiceMode,
  requireLoginMatch: true,
  buildFields: (r, name, observed, client) => {
    'name': name,
    'type': 'trusttunnel',
    'server': r.spec['endpoint'],
    'port': r.spec['externalPort'],
    'username': client['username'],
    'password': client['password'],
    'sni': r.spec['domain'],
    'client-fingerprint': defaultClientFingerprint,
    'udp': true,
    'quic': r.spec['quic'],
  },
);
