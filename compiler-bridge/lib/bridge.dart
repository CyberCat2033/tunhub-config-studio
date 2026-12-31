import 'package:tunhub_domain/tunhub_domain.dart';
import 'package:tunhub_profile_compiler/tunhub_profile_compiler.dart';

typedef Json = Map<String, Object?>;

Json preview(Json request) {
  const compiler = ProfileCompiler();
  final template = request['template'] as String;
  final core = ProfileCore.fromJson(request['core']);
  Set<String> names(String key) =>
      (request[key] as List? ?? const []).cast<String>().toSet();
  final hidden = names('hiddenProxies');
  final excluded = names('coreExcludedProxies');
  final omitted = {...hidden, ...excluded};
  final proxies = [
    for (final node in (request['proxies'] as List).cast<Map>())
      if (!omitted.contains(node['name']))
        ProxyDescriptor(node['name'] as String, node['type'] as String),
  ];

  // preview exposes only core exclusions. Both kinds use the same pruning
  // pass in ProfileCompiler, but service-mode errors have a different code.
  final result = compiler.preview(
    template: template,
    core: core,
    proxies: proxies,
    coreExcludedProxies: omitted,
  );
  final coreGroups = <Object?>{};
  if (hidden.isNotEmpty &&
      excluded.isNotEmpty &&
      result.diagnostics.any((d) => d.code == 'core_excluded_group_empty')) {
    final groups = compiler.prepare(template).root['proxy-groups'] as List;
    for (final group in groups.whereType<Map>()) {
      final members = group['proxies'];
      if (members is List && members.any(excluded.contains)) {
        coreGroups.add(group['name']);
      }
    }
  }

  return {
    'id': request['id'],
    'targetCore': ProfileCompiler.targetCore,
    'core': result.core.wireName,
    'groups': [
      for (final group in result.groups)
        {
          'name': group.name,
          'members': group.members,
          'fallback': group.fallback,
          'complete': group.complete,
        },
    ],
    'diagnostics': [
      for (final d in result.diagnostics)
        {
          'code':
              d.code == 'core_excluded_group_empty' &&
                  hidden.isNotEmpty &&
                  !coreGroups.contains(d.subject)
              ? 'service_mode_group_empty'
              : d.code,
          'severity': d.severity.name,
          'subject': d.subject,
        },
    ],
    'hasBlockingErrors': result.hasBlockingErrors,
  };
}
