import 'package:tunhub_domain/tunhub_domain.dart';
import 'prepared_proxy.dart';
import 'access_diagnostic.dart';
import 'protocol_accesses.dart';

/// With [skipServiceMode], resources of servers in service mode are left out
/// before any access check, so their pending state never blocks a profile.
/// Proxy names are still computed over every resource.
List<PreparedProxy> naiveUserAccesses(
  VpnWorkspace workspace,
  String userId, {
  Map<String, String> serverNames = const {},
  void Function(ProfileAccessException)? onPending,
  bool skipServiceMode = false,
}) => resolveProtocolAccesses<NaiveEndpoint>(
  workspace: workspace,
  userId: userId,
  protocol: ClientProtocol.naive,
  diagnosticProtocol: 'NaiveProxy',
  conflictError: 'naive_conflict',
  serverNames: serverNames,
  onPending: onPending,
  skipServiceMode: skipServiceMode,
  requireLoginMatch: true,
  buildFields: (r, name, observed, client) => {
    'name': name,
    'type': 'naive',
    'server': r.spec['endpoint'],
    'port': r.spec['externalPort'],
    'username': client['username'],
    'password': client['password'],
    'sni': r.spec['domain'],
    'udp': true,
    'udp-over-tcp': true,
    'quic': observed['front'] != null ? false : r.spec['quic'],
  },
);
