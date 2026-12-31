import '../vpn.dart';
import 'exit_ip.dart';
import 'ip_address.dart';
import 'listen_ports.dart';
import 'tls_front.dart';

/// Kind of service bound to or referencing a server IP address.
enum AddressServiceKind {
  vless,
  vlessRelay,
  trustTunnel,
  naiveProxy,
  amneziaWg,
  foreign,
  exitIp,
  ssh,
}

/// One service associated with a server IP address.
final class AddressServiceUsage {
  const AddressServiceUsage({
    required this.kind,
    this.id,
    this.name = '',
    this.protocolLabel = '',
    this.port,
    this.enabled = true,
  });

  final AddressServiceKind kind;

  /// Resource or external item identifier used to highlight the service
  /// currently being edited in a form.
  final String? id;

  /// User-assigned name or detected program name (`nginx`, `haproxy`, etc.).
  final String name;

  /// Optional protocol label for non-VLESS external 3x-ui inbounds.
  final String protocolLabel;
  final int? port;
  final bool enabled;

  bool get isInfrastructure =>
      kind == AddressServiceKind.foreign ||
      kind == AddressServiceKind.exitIp ||
      kind == AddressServiceKind.ssh;
}

/// Index of services using each canonical IP address on one server.
final class ServerAddressUsage {
  const ServerAddressUsage._(this._byAddress);
  const ServerAddressUsage.empty() : _byAddress = const {};

  final Map<String, List<AddressServiceUsage>> _byAddress;

  bool get isEmpty => _byAddress.isEmpty;

  /// Services referencing [address], with [currentId] placed first when set.
  List<AddressServiceUsage> of(String address, {String? currentId}) {
    final key = _canonicalIp(address);
    if (key == null) return const [];
    final items = _byAddress[key];
    if (items == null || items.isEmpty) return const [];
    if (currentId == null) return items;
    final index = items.indexWhere((item) => item.id == currentId);
    if (index <= 0) return items;
    return List.unmodifiable([
      items[index],
      ...items.take(index),
      ...items.skip(index + 1),
    ]);
  }

  /// Active services listening on a wildcard (`0.0.0.0` or `::`).
  List<({String wildcard, AddressServiceUsage service})> get wildcardServices =>
      List.unmodifiable([
        for (final wildcard in const ['0.0.0.0', '::'])
          for (final service
              in _byAddress[wildcard] ?? const <AddressServiceUsage>[])
            if (service.enabled) (wildcard: wildcard, service: service),
      ]);
}

/// Collects which services use each IP address of [serverId] from already
/// loaded workspace, runner discovery, shared front, exit IP and SSH state.
ServerAddressUsage collectServerAddressUsage({
  required String serverId,
  VpnWorkspace? workspace,
  Iterable<Map<String, dynamic>> panels = const [],
  Set<int> relayInboundIds = const {},
  Iterable<Map<String, dynamic>> externalTt = const [],
  TlsFrontState? front,
  ExitIpState? exitIp,
  String? sshAddress,
  int? sshPort,
}) {
  final byAddress = <String, List<AddressServiceUsage>>{};
  final occupiedPorts = <({String address, int port})>[];

  void add(
    String? rawAddress,
    AddressServiceUsage usage, {
    bool trackPort = false,
  }) {
    final address = _canonicalIp(rawAddress);
    if (address == null) return;
    byAddress.putIfAbsent(address, () => []).add(usage);
    if (trackPort && usage.enabled && usage.port != null) {
      occupiedPorts.add((address: address, port: usage.port!));
    }
  }

  final panelList = panels.toList(growable: false);
  final externalTtList = externalTt.toList(growable: false);
  final ownedPanelRows = <(int, int)>{};
  final ownedTtIds = <String>{};

  if (workspace != null) {
    final resourceWorkspace = workspace.resourceWorkspaceId(serverId);

    for (final inbound in workspace.inbounds) {
      if (inbound.serverId != serverId) continue;
      final adoption = inbound.spec['adoption'] as Map?;
      final managedRemark = 'TunHub:$resourceWorkspace:${inbound.id}';
      Map? matchedRow;
      int? matchedRowId;
      for (final panel in panelList) {
        final panelPort = panel['port'];
        if (panelPort is! int) continue;
        for (final row in (panel['inbounds'] as List? ?? const [])) {
          if (row is! Map) continue;
          final rowId = row['id'];
          final isAdoptedMatch =
              adoption != null &&
              adoption['sourceId'] == '$rowId' &&
              adoption['panelPort'] == panelPort;
          final isManagedMatch = row['name'] == managedRemark;
          if (isAdoptedMatch || isManagedMatch) {
            if (rowId is int) {
              ownedPanelRows.add((panelPort, rowId));
              matchedRowId ??= rowId;
            }
            matchedRow ??= row;
          }
        }
      }
      if (inbound.deleted) continue;
      final String? rawAddress;
      final int? port;
      if (adoption != null) {
        final rowListen = matchedRow?['listen'];
        rawAddress = matchedRow != null
            ? ((rowListen is String && rowListen.trim().isNotEmpty)
                  ? rowListen
                  : '0.0.0.0')
            : inbound.spec['endpoint'] as String?;
        port =
            _asInt(matchedRow?['port']) ??
            _asInt(inbound.spec['externalPort']) ??
            _asInt(inbound.spec['port']);
      } else {
        rawAddress = inbound.spec['listen'] as String?;
        port = _asInt(inbound.spec['port']);
      }
      final isRelay =
          matchedRowId != null && relayInboundIds.contains(matchedRowId);
      add(
        rawAddress,
        AddressServiceUsage(
          kind: isRelay
              ? AddressServiceKind.vlessRelay
              : AddressServiceKind.vless,
          id: inbound.id,
          name: inbound.name.trim(),
          port: port,
          enabled: inbound.enabled,
        ),
        trackPort: true,
      );
    }

    for (final endpoint in workspace.ttEndpoints) {
      if (endpoint.serverId != serverId) continue;
      final adoption = endpoint.spec['adoption'] as Map?;
      final sourceId = adoption?['sourceId'] as String?;
      if (sourceId != null) ownedTtIds.add(sourceId);
      if (endpoint.deleted) continue;
      Map? matchedExternal;
      if (sourceId != null) {
        for (final item in externalTtList) {
          if (item['id'] == sourceId) {
            matchedExternal = item;
            break;
          }
        }
      }
      final extValues = matchedExternal?['values'] as Map?;
      final rawAddress = adoption != null
          ? (extValues?['listen'] as String? ??
                endpoint.spec['endpoint'] as String?)
          : endpoint.spec['listen'] as String?;
      final port = adoption != null
          ? (_asInt(extValues?['port']) ??
                _asInt(endpoint.spec['externalPort']) ??
                _asInt(endpoint.spec['port']))
          : _asInt(endpoint.spec['port']);
      add(
        rawAddress,
        AddressServiceUsage(
          kind: AddressServiceKind.trustTunnel,
          id: endpoint.id,
          name: endpoint.name.trim(),
          port: port,
          enabled: endpoint.enabled,
        ),
        trackPort: true,
      );
    }

    for (final endpoint in workspace.naiveEndpoints) {
      if (endpoint.serverId != serverId || endpoint.deleted) continue;
      add(
        endpoint.spec['listen'] as String?,
        AddressServiceUsage(
          kind: AddressServiceKind.naiveProxy,
          id: endpoint.id,
          name: endpoint.name.trim(),
          port: _asInt(endpoint.spec['port']),
          enabled: endpoint.enabled,
        ),
        trackPort: true,
      );
    }

    for (final iface in workspace.awgInterfaces) {
      if (iface.serverId != serverId || iface.deleted) continue;
      add(
        iface.spec['endpoint'] as String?,
        AddressServiceUsage(
          kind: AddressServiceKind.amneziaWg,
          id: iface.id,
          name: iface.name.trim(),
          port:
              _asInt(iface.spec['externalPort']) ?? _asInt(iface.spec['port']),
          enabled: iface.enabled,
        ),
      );
    }
  }

  for (final panel in panelList) {
    final panelPort = panel['port'];
    if (panelPort is! int) continue;
    for (final row in (panel['inbounds'] as List? ?? const [])) {
      if (row is! Map) continue;
      final rowId = row['id'];
      if (rowId is int && ownedPanelRows.contains((panelPort, rowId))) continue;
      final remark = '${row['name'] ?? ''}'.trim();
      if (remark.startsWith('TunHub:probe:')) continue;
      final listen = '${row['listen'] ?? ''}'.trim();
      final protocol = '${row['protocol'] ?? ''}'.trim().toLowerCase();
      final isVless = protocol == 'vless';
      final isRelay =
          isVless && rowId is int && relayInboundIds.contains(rowId);
      add(
        listen.isEmpty ? '0.0.0.0' : listen,
        AddressServiceUsage(
          kind: isRelay
              ? AddressServiceKind.vlessRelay
              : isVless
              ? AddressServiceKind.vless
              : AddressServiceKind.foreign,
          id: 'external-$panelPort-$rowId',
          name: remark,
          protocolLabel: isVless ? '' : '3x-ui · ${_protocolTitle(protocol)}',
          port: _asInt(row['port']),
          enabled: row['enabled'] != false,
        ),
        trackPort: true,
      );
    }
  }

  for (final item in externalTtList) {
    final id = item['id'];
    if (id is! String || ownedTtIds.contains(id)) continue;
    final values = item['values'] as Map?;
    add(
      values?['listen'] as String?,
      AddressServiceUsage(
        kind: AddressServiceKind.trustTunnel,
        id: 'external-tt-$id',
        name: '${item['name'] ?? ''}'.trim(),
        port: _asInt(values?['port']),
        enabled: item['active'] != false,
      ),
      trackPort: true,
    );
  }

  if (front != null) {
    for (final foreign in front.foreign) {
      if (foreign.program == 'front') continue;
      final address = _canonicalIp(foreign.address);
      if (address == null) continue;
      final explained = occupiedPorts.any(
        (held) =>
            held.port == foreign.port &&
            listenAddressesOverlap(held.address, address),
      );
      if (explained) continue;
      add(
        address,
        AddressServiceUsage(
          kind: AddressServiceKind.foreign,
          name: foreign.program.trim(),
          port: foreign.port,
        ),
      );
    }
  }

  if (exitIp != null && exitIp.enabled) {
    if (exitIp.ipv4.isNotEmpty) {
      add(
        exitIp.ipv4,
        const AddressServiceUsage(
          kind: AddressServiceKind.exitIp,
          id: 'exit-ip-v4',
        ),
      );
    }
    if (exitIp.ipv6.isNotEmpty) {
      add(
        exitIp.ipv6,
        const AddressServiceUsage(
          kind: AddressServiceKind.exitIp,
          id: 'exit-ip-v6',
        ),
      );
    }
  }

  add(
    sshAddress,
    AddressServiceUsage(kind: AddressServiceKind.ssh, port: sshPort),
  );

  final sorted = <String, List<AddressServiceUsage>>{
    for (final entry in byAddress.entries)
      entry.key: List.unmodifiable(_sortUsage(entry.value)),
  };
  return ServerAddressUsage._(Map.unmodifiable(sorted));
}

List<AddressServiceUsage> _sortUsage(List<AddressServiceUsage> items) {
  final indexed = [for (var i = 0; i < items.length; i++) (i, items[i])];
  int rank(AddressServiceUsage u) => switch (u.kind) {
    AddressServiceKind.vless ||
    AddressServiceKind.vlessRelay ||
    AddressServiceKind.trustTunnel ||
    AddressServiceKind.naiveProxy ||
    AddressServiceKind.amneziaWg => u.enabled ? 0 : 1,
    AddressServiceKind.foreign => 2,
    AddressServiceKind.exitIp => 3,
    AddressServiceKind.ssh => 4,
  };
  indexed.sort((a, b) {
    final byRank = rank(a.$2).compareTo(rank(b.$2));
    return byRank != 0 ? byRank : a.$1.compareTo(b.$1);
  });
  return [for (final item in indexed) item.$2];
}

String? _canonicalIp(String? raw) {
  if (raw == null) return null;
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return null;
  if (trimmed == '*') return '::';
  return IpAddress.tryParse(trimmed.split('%').first)?.canonical;
}

int? _asInt(Object? value) => value is int ? value : null;

String _protocolTitle(String protocol) => switch (protocol) {
  'vmess' => 'VMess',
  'trojan' => 'Trojan',
  'shadowsocks' => 'Shadowsocks',
  'socks' => 'SOCKS',
  'http' => 'HTTP',
  'wireguard' => 'WireGuard',
  '' => 'inbound',
  _ => protocol.toUpperCase(),
};
