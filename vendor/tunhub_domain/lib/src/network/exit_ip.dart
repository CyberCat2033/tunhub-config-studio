/// Server outbound source IP state (runner `exit_ip_state`): lets direct VPN
/// traffic leave via a chosen public IPv4/IPv6 assigned to this server when
/// client egress is disabled.
final class ExitIpState {
  const ExitIpState({
    required this.observedHash,
    this.enabled = false,
    this.ipv4 = '',
    this.ipv6 = '',
    this.availableIpv4 = const [],
    this.availableIpv6 = const [],
    this.phase = 'applied',
    this.vless = 'skipped',
    this.awg = 'skipped',
    this.tt = 'skipped',
  });

  factory ExitIpState.fromJson(Map value) {
    final protocols = value['protocols'] is Map
        ? value['protocols'] as Map
        : const <String, Object?>{};
    return ExitIpState(
      observedHash: value['observedHash'] as String,
      enabled: value['enabled'] == true,
      ipv4: value['ipv4'] as String? ?? '',
      ipv6: value['ipv6'] as String? ?? '',
      availableIpv4: [
        for (final ip in value['availableIpv4'] as List? ?? const []) '$ip',
      ],
      availableIpv6: [
        for (final ip in value['availableIpv6'] as List? ?? const []) '$ip',
      ],
      phase: value['phase'] as String? ?? 'applied',
      vless: protocols['vless'] as String? ?? 'skipped',
      awg: protocols['awg'] as String? ?? 'skipped',
      tt: protocols['tt'] as String? ?? 'skipped',
    );
  }

  final String observedHash, ipv4, ipv6, phase, vless, awg, tt;
  final bool enabled;
  final List<String> availableIpv4, availableIpv6;

  /// True when the server has at least one selectable public IPv4 or IPv6.
  bool get hasAddresses => availableIpv4.isNotEmpty || availableIpv6.isNotEmpty;

  /// True when changing the exit IP is meaningful (multiple choices in either
  /// family, or a pinned IP that can be reset).
  bool get canChange =>
      enabled || availableIpv4.length > 1 || availableIpv6.length > 1;

  Map<String, Object?> applyPayload({
    required String panelId,
    required String ipv4,
    required String ipv6,
  }) => {
    'panelId': panelId,
    'ipv4': ipv4,
    'ipv6': ipv6,
    'observedHash': observedHash,
  };
}
