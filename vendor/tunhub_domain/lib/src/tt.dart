import 'tt_contract.g.dart';
import 'vless_contract.g.dart';
import 'adopted_resource.dart';
import 'tls_endpoint_spec.dart';
import 'vpn_resource.dart';

final class TrustTunnelEndpoint implements VpnResource {
  TrustTunnelEndpoint({
    required this.serverId,
    required Map<String, Object?> spec,
  }) : spec = Map.unmodifiable({
         ...spec,
         if (spec['adoption'] != null)
           'adoption': Map<String, Object?>.unmodifiable(
             spec['adoption'] as Map,
           ),
       }) {
    try {
      validateVlessSchema(
        spec,
        ttSchema['properties']['resources']['items'] as Map,
      );
      if (spec.containsKey('adoption')) {
        validateAdoptedResource(spec);
        return;
      }
      validateTlsEndpointSpec(spec, errorCode: 'tt_invalid');
    } on FormatException {
      throw const FormatException('tt_invalid');
    }
  }
  factory TrustTunnelEndpoint.fromJson(Map j) => TrustTunnelEndpoint(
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

void validateTtPayload(Map<String, Object?> payload) =>
    validateVlessSchema(payload, ttSchema);
