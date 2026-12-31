/// Client VPN protocols that a profile core may support.
enum ClientProtocol {
  vless(
    targetPrefix: '',
    wireName: 'vless',
    usesPanel: true,
    usesSharedFront: true,
    hasUserLogin: false,
    errorPrefix: 'vless_',
    mihomoType: 'vless',
    mihomoTypeLabel: 'VLESS',
    proxyNamePrefix: 'VLESS',
  ),
  amneziaWg(
    targetPrefix: 'awg/',
    wireName: 'awg',
    usesPanel: false,
    usesSharedFront: false,
    hasUserLogin: false,
    errorPrefix: 'awg_',
    mihomoType: 'wireguard',
    mihomoTypeLabel: 'WireGuard',
    proxyNamePrefix: 'AmneziaWG',
  ),
  trustTunnel(
    targetPrefix: 'tt/',
    wireName: 'tt',
    usesPanel: false,
    usesSharedFront: true,
    hasUserLogin: true,
    errorPrefix: 'tt_',
    mihomoType: 'trusttunnel',
    mihomoTypeLabel: 'TrustTunnel',
    proxyNamePrefix: 'TrustTunnel',
  ),
  naive(
    targetPrefix: 'naive/',
    wireName: 'naive',
    usesPanel: false,
    usesSharedFront: true,
    hasUserLogin: true,
    errorPrefix: 'naive_',
    mihomoType: 'naive',
    mihomoTypeLabel: 'Naive',
    proxyNamePrefix: 'Naive',
  );

  const ClientProtocol({
    required this.targetPrefix,
    required this.wireName,
    required this.usesPanel,
    required this.usesSharedFront,
    required this.hasUserLogin,
    required this.errorPrefix,
    required this.mihomoType,
    required this.mihomoTypeLabel,
    required this.proxyNamePrefix,
  });

  final String targetPrefix;
  final String wireName;
  final bool usesPanel;
  final bool usesSharedFront;
  final bool hasUserLogin;
  final String errorPrefix;
  final String mihomoType;
  final String mihomoTypeLabel;
  final String proxyNamePrefix;

  /// Workspace target key for this protocol on physical [serverId].
  String targetFor(String serverId) => '$targetPrefix$serverId';

  static ClientProtocol? fromMihomoType(Object? raw) {
    if (raw is! String) return null;
    for (final protocol in values) {
      if (protocol.mihomoType == raw) return protocol;
    }
    return null;
  }

  static ClientProtocol? fromMihomoTypeLabel(Object? raw) {
    if (raw is! String) return null;
    for (final protocol in values) {
      if (protocol.mihomoTypeLabel == raw) return protocol;
    }
    return null;
  }
}

/// Client core targeted when compiling and validating a user's profile.
enum ProfileCore {
  mihomo({
    ClientProtocol.vless,
    ClientProtocol.amneziaWg,
    ClientProtocol.trustTunnel,
  }),
  concord({
    ClientProtocol.vless,
    ClientProtocol.amneziaWg,
    ClientProtocol.naive,
  });

  const ProfileCore(this.supportedProtocols);

  final Set<ClientProtocol> supportedProtocols;

  String get wireName => name;

  bool supports(ClientProtocol protocol) =>
      supportedProtocols.contains(protocol);

  static ProfileCore fromJson(Object? raw) => switch (raw) {
    null || 'mihomo' => ProfileCore.mihomo,
    'concord' => ProfileCore.concord,
    _ => throw const FormatException('vpn_user_invalid'),
  };
}
