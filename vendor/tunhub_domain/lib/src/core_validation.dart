import 'cancellation.dart';
import 'profile_core.dart';

enum CoreConfigStatus { valid, invalid, incomplete, cancelled, unavailable }

final class CoreConfigCheck {
  const CoreConfigCheck({
    required this.status,
    required this.code,
    required this.profileHash,
    required this.checkedAt,
    this.version = '',
    this.resourcesHash = '',
    this.path,
    this.core = ProfileCore.mihomo,
  });
  final CoreConfigStatus status;
  final String code, profileHash, version, resourcesHash;
  final DateTime checkedAt;
  final String? path;
  final ProfileCore core;
  @override
  String toString() => 'CoreConfigCheck(${status.name}, $code)';
}

abstract interface class CoreConfigValidator {
  Future<CoreConfigCheck> validate(String yaml, CancellationToken cancellation);
}

typedef CoreValidatorResolver = CoreConfigValidator? Function(ProfileCore core);
