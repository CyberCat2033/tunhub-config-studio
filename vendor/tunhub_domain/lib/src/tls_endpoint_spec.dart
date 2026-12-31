import 'network/ip_address.dart';

final _hostPort = RegExp(
  r'^(?:\[([0-9A-Fa-f:.]+)\]|([A-Za-z0-9.\-]+)):([0-9]{1,5})$',
);

/// `host:port` or `[IPv6]:port`, port 1–65535; null otherwise. The host is
/// ASCII only: a non-ASCII name is written as `xn--…` (Dart has no IDNA,
/// and `Uri` would percent-encode it). An IPv6 host comes without brackets.
/// Shared by [VlessInbound] and the inbound form.
({String host, int port})? parseHostPort(String value) {
  final m = _hostPort.firstMatch(value);
  if (m == null) return null;
  final ipv6 = m.group(1);
  if (ipv6 != null) {
    try {
      Uri.parseIPv6Address(ipv6);
    } on FormatException {
      return null;
    }
  }
  final port = int.parse(m.group(3)!);
  if (port < 1 || port > 65535) return null;
  return (host: ipv6 ?? m.group(2)!, port: port);
}

final _tlsDomainLabel = RegExp(
  r'^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$',
);

/// Shared semantic validation for TLS-fronted endpoint specs (TrustTunnel and
/// NaiveProxy).
void validateTlsEndpointSpec(
  Map<String, Object?> spec, {
  required String errorCode,
}) {
  final listenRaw = spec['listen'];
  if (listenRaw is! String) throw FormatException(errorCode);
  final IpAddress listen;
  try {
    listen = IpAddress.parse(listenRaw);
  } on FormatException {
    throw FormatException(errorCode);
  }
  if (listen.category == IpCategory.multicast ||
      const {'0.0.0.0', '::', '[::]'}.contains(spec['endpoint']) ||
      spec['deleted'] == true && spec['enabled'] == true) {
    throw FormatException(errorCode);
  }
  final domain = spec['domain'];
  if (domain is! String ||
      !domain.contains('.') ||
      domain.length > 253 ||
      !domain.split('.').every(_tlsDomainLabel.hasMatch)) {
    throw FormatException(errorCode);
  }
  if (spec['quic'] is! bool) {
    throw FormatException(errorCode);
  }
  if (spec['outbound'] == 'socks5') {
    final socksAddress = spec['socksAddress'];
    if (socksAddress is! String || parseHostPort(socksAddress) == null) {
      throw FormatException(errorCode);
    }
  }
}
