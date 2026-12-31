import { expect, it } from 'vitest'
import { lintYaml, type Finding } from '@/core/linter'
import { parseYaml, readRules } from '@/core/yamlEngine'
import { daily } from './fixtures'

function fix(source: string, code: Finding['code']) {
  const finding = lintYaml(source, 'concord').find(f => f.code === code)!
  expect(finding.id).toBeTruthy()
  expect(finding.en).toBeTruthy()
  expect(finding.ru).toMatch(/[а-я]/i)
  expect(finding.line).toBeGreaterThan(0)
  const fixed = finding.fix!(source)
  expect(lintYaml(fixed, 'concord').map(f => f.code)).not.toContain(code)
  return fixed
}

it('flags shadowed domain suffixes, duplicates and everything after MATCH', () => {
  const source = `rules:
  - DOMAIN-SUFFIX,example.org,DIRECT
  - DOMAIN,sub.example.org,REJECT
  - DST-PORT,53,DIRECT
  - DST-PORT,53,REJECT
  - MATCH,REJECT
  - NETWORK,tcp,DIRECT`
  expect(lintYaml(source).map(f => [f.code, f.line])).toEqual([
    ['rule_shadowed', 3], ['rule_shadowed', 5], ['rule_shadowed', 7],
  ])
  expect(fix('rules: ["MATCH,DIRECT","DOMAIN,a,REJECT"]', 'rule_shadowed')).toBe('rules: ["MATCH,DIRECT"]')
})

it('keeps LAN IP checks DNS-free without rewriting other rules', () => {
  const broken = daily.replace('192.168.0.0/16,DIRECT,no-resolve', '192.168.0.0/16,DIRECT')
  expect(fix(broken, 'missing_no_resolve_lan')).toBe(daily)
})

it('repairs a dynamic group and missing MTProto ranges without touching nearby comments', () => {
  const unsafe = daily.replace('    empty-fallback: REJECT\n', '')
  const safe = fix(unsafe, 'missing_empty_fallback_reject')
  expect(parseYaml(safe).groups).toEqual(parseYaml(daily).groups)
  const broken = daily.replace('    - 149.154.160.0/20\n', '')
  expect(fix(broken, 'mtproto_sniffer_missing')).toBe(daily)
})

it('restores a missing bootstrap rule before all dependent rules', () => {
  const broken = daily.replace('  - IP-CIDR,77.88.8.8/32,DIRECT,no-resolve\n', '')
  expect(readRules(fix(broken, 'dns_bootstrap_missing_direct'))[0].raw).toBe('IP-CIDR,77.88.8.8/32,DIRECT,no-resolve')
})

it('closes configured listeners and LAN sharing in a single fix', () => {
  const open = daily.replace('allow-lan: false', 'allow-lan: true').replace('mixed-port: 0', 'mixed-port: 7890')
  expect(fix(open, 'open_ports_or_lan')).toBe(daily)
})

it('reports non-HTTPS providers for Concord alone and keeps static proxies intact', () => {
  const source = daily.replace('https://raw.', 'http://raw.')
  expect(lintYaml(source, 'mihomo')).toEqual([])
  expect(fix(source, 'concord_non_https_provider')).toBe(daily)
  expect(lintYaml('proxies: [{name: Custom, type: vless}]')).toMatchObject([
    { code: 'static_proxies_present', line: 1, fix: undefined },
  ])
})

it('detects covered subnets and ports without treating a no-resolve rule as a DNS lookup', () => {
  const source = `rules:
  - IP-CIDR,1.2.0.0/16,DIRECT,no-resolve
  - IP-CIDR,1.2.3.4/32,REJECT,no-resolve
  - IP-CIDR,1.2.3.4/32,REJECT
  - DST-PORT,6881-6889,DIRECT
  - DST-PORT,6882,REJECT`
  expect(lintYaml(source).map(f => f.line)).toEqual([3, 6])
})
