import 'dart:io';

import 'package:test/test.dart';
import 'package:tunhub_compiler_bridge/bridge.dart';
import 'package:tunhub_profile_compiler/tunhub_profile_compiler.dart';

void main() {
  for (final core in ['mihomo', 'concord']) {
    for (final fixture in ['default', 'base']) {
      test('$fixture.yml / $core', () {
        final response = preview({
          'id': 'check',
          'core': core,
          'template': File('../fixtures/$fixture.yml').readAsStringSync(),
          'proxies': [
            {'name': 'VLESS-Alex_NL', 'type': 'VLESS'},
            {'name': 'AmneziaWG-Alex_DE', 'type': 'WireGuard'},
            if (core == 'mihomo')
              {'name': 'TrustTunnel-Alex_FI', 'type': 'TrustTunnel'}
            else
              {'name': 'Naive-Alex_SE', 'type': 'Naive'},
          ],
        });
        expect(response['id'], 'check');
        expect(response['targetCore'], ProfileCompiler.targetCore);
        expect(response['core'], core);
        expect(
          response['hasBlockingErrors'],
          false,
          reason: '${response['diagnostics']}',
        );
        final groups = (response['groups'] as List).cast<Map>();
        expect(
          groups.last['name'],
          fixture == 'default' ? 'Fallback' : 'SmartSelector',
        );
        expect(groups.first['members'], contains('VLESS-Alex_NL'));
        expect(groups.first['members'], isNot(contains('AmneziaWG-Alex_DE')));
      });
    }
  }

  test('pruning preserves both diagnostic reasons', () {
    final result = preview({
      'template': '''
proxy-groups:
  - {name: A, type: select, proxies: [hidden]}
  - {name: B, type: select, proxies: [excluded]}
''',
      'proxies': [],
      'hiddenProxies': ['hidden'],
      'coreExcludedProxies': ['excluded'],
    });
    final errors = (result['diagnostics'] as List).cast<Map>().where(
      (d) => d['severity'] == 'error',
    );
    expect(errors.map((d) => d['code']), [
      'service_mode_group_empty',
      'core_excluded_group_empty',
    ]);
  });
}
