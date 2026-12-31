import 'naive_contract.g.dart';
import 'vless_contract.g.dart';
import 'tls_endpoint_spec.dart';
import 'vpn_resource.dart';

final class NaiveEndpoint implements VpnResource {
  NaiveEndpoint({required this.serverId, required Map<String, Object?> spec})
    : spec = Map.unmodifiable(spec) {
    try {
      validateVlessSchema(
        spec,
        naiveSchema['properties']['resources']['items'] as Map,
      );
      validateTlsEndpointSpec(spec, errorCode: 'naive_invalid');
    } on FormatException {
      throw const FormatException('naive_invalid');
    }
  }
  factory NaiveEndpoint.fromJson(Map j) => NaiveEndpoint(
    serverId: j['serverId'] as String,
    spec: Map<String, Object?>.from(j['spec'] as Map),
  );
  @override
  final String serverId;
  @override
  final Map<String, Object?> spec;
  @override
  String get id => spec['id'] as String;
  @override
  String get name => spec['name'] as String;
  @override
  bool get enabled => spec['enabled'] as bool;
  @override
  bool get deleted => spec['deleted'] as bool;
  @override
  bool get isClientActive => enabled && !deleted;
  @override
  Map<String, Object?> toJson() => {'serverId': serverId, 'spec': spec};
}

void validateNaivePayload(Map<String, Object?> payload) =>
    validateVlessSchema(payload, naiveSchema);
