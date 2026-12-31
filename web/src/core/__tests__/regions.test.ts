import { expect, it } from 'vitest'
import { previewSync } from '../compilerClient'
import { projectLanes, moveServiceToLane, addCustomRule } from '../lanes'
import { lintYaml } from '../linter'
import { compilerInput } from '../proxyGroups'
import { applyRegion, buildCustomRegion, detectRegion, toggleProviderPack } from '../regions'
import { traceRoute } from '../routeTracer'
import { isGeoIp, isQuic } from '../rules'
import { cnSuffixes, irSuffixes } from '../services'
import { parseYaml, readRules, reorderRule } from '../yamlEngine'
import { daily } from './fixtures'

it.each(['ru', 'cn', 'ir', 'global', 'tr'] as const)('compiles %s and preserves user edits', id => {
  const source = addCustomRule(daily, 'custom.test', 'block').replace('mode: rule', 'mode: rule # keep me')
  const yaml = applyRegion(source, id === 'tr' ? buildCustomRegion('TR', { splitDns: 'tls://dns.google' }) : id)
  expect(yaml).toContain('mode: rule # keep me')
  expect(yaml).toContain('proxies: []')
  expect(detectRegion(yaml)).toBe(id)
  expect(traceRoute(yaml, 'custom.test').rule.target).toBe('REJECT')
  for (const core of ['mihomo', 'concord'] as const) {
    const result = previewSync({ id, ...compilerInput(yaml, { core }) })
    expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([])
  }
  if (id !== 'ru') expect(yaml).not.toContain('RULE-SET,geosite-ru,')
  if (id === 'global') {
    expect(traceRoute(yaml, 'steamcontent.com').rule.target).toBe('Fallback')
    expect(traceRoute(yaml, 'gosuslugi.ru').dns.transports).toEqual(['DoT', 'DoT'])
  } else {
    expect(projectLanes(yaml)[0].lane).toBe('direct')
    expect(traceRoute(moveServiceToLane(yaml, 'banks', 'block'), 'example.' + id).rule.target).toBe('REJECT')
  }
  expect(lintYaml(yaml)).toEqual([])
})

it.each(['cn','ir'] as const)('traces domestic and foreign services in %s, fixes rule order', id => {
  const source = applyRegion(daily, id)
  for (const host of id === 'cn' ? cnSuffixes : irSuffixes) {
    expect(traceRoute(source, host).rule.target).toBe('DIRECT')
  }
  for (const host of ['youtube.com','github.com','t.me','chatgpt.com','149.154.167.50']) {
    expect(traceRoute(source, host).rule.target).toBe('Fallback')
  }
  const ip = id === 'cn' ? '114.114.114.114' : '5.160.1.1'
  expect(traceRoute(source, ip).conditionalReason).toContain('offline_rule_set:geoip-' + id)
  expect(traceRoute(source, ip).rule.target).toBe('DIRECT')
  const rules = readRules(source)
  const bad = reorderRule(source, rules.findIndex(isQuic), rules.findIndex(isGeoIp))
  const fix = lintYaml(bad).find(f => f.code === 'quic_after_geoip')!.fix!
  expect(traceRoute(fix(bad), 'youtube.com:443/udp').rule.target).toBe('REJECT')
})

it('removes old regional policy and providers across multiple switches', () => {
  const ir = applyRegion(applyRegion(daily, 'cn'), 'ir')
  expect(ir).not.toMatch(/alidns|geosite-cn|geoip-cn|geosite-apple-cn/)
  const ru = applyRegion(ir, 'ru')
  expect(traceRoute(ru, 'gosuslugi.ru').dns.servers[0]).toContain('yandex')
  expect(parseYaml(ru).data['rule-providers']).toEqual(parseYaml(daily).data['rule-providers'])
  expect(() => buildCustomRegion('tr/')).toThrow()
})

it('distinguishes the AI list from a country and can remove it', () => {
  const source = toggleProviderPack(daily, 'geosite-ai', true)
  expect(detectRegion(source)).toBe('ru')
  expect(traceRoute(source, 'claude.ai').rule.raw).toContain('geosite-ai')
  expect(toggleProviderPack(source, 'geosite-ai', false)).not.toContain('geosite-ai')
})

it.each([
  ['geosite-cn', 'baidu.com'], ['geosite-ir', 'aparat.com'], ['geosite-apple-cn', 'icloud.com.cn'],
  ['geosite-telegram', 'web.telegram.org'], ['geoip-telegram', '149.154.167.50'],
  ['geosite-ai', 'gemini.google.com'], ['geosite-ads', 'doubleclick.net'],
])('treats a sample in %s as a prediction', (set, host) => {
  const result = traceRoute('rules: ["RULE-SET,' + set + ',DIRECT", "MATCH,REJECT"]', host)
  expect(result.rule.index).toBe(0)
  expect(result.conditionalReason).toBe('offline_rule_set:' + set)
})

it('preserves CRLF, unrelated DNS entries and custom rules on repeated region changes', () => {
  const input = daily.replace('  nameserver-policy:', '  nameserver-policy:\n    "work.example": [system] # keep')
    .replaceAll('\n', '\r\n')
  const cn = applyRegion(input, 'cn')
  const again = applyRegion(cn, 'cn')
  expect(again).toContain('"work.example": [system] # keep')
  expect(again).not.toMatch(/(?<!\r)\n/)
  expect(parseYaml(again).data).toEqual(parseYaml(cn).data)
})

it('creates custom country suffix, domain and IP providers with optional split DNS', () => {
  const custom = buildCustomRegion('kz', { splitDns: ['https://dns.example/dns-query'] })
  const yaml = applyRegion(daily, custom)
  expect(traceRoute(yaml, 'example.kz').rule.target).toBe('DIRECT')
  expect(traceRoute(yaml, 'example.kz').dns.servers).toEqual(custom.splitDns)
  expect(parseYaml(yaml).data['rule-providers']).toMatchObject({
    'geosite-kz': { url: expect.stringMatching(/geosite\/kz\.mrs$/) },
    'geoip-kz': { url: expect.stringMatching(/geoip\/kz\.mrs$/) },
  })
  expect(lintYaml(yaml)).toEqual([])
})

it('fixes QUIC after any named GeoIP provider', () => {
  const source = 'rules: ["RULE-SET,geoip-private,DIRECT", "AND,((NETWORK,udp),(DST-PORT,443)),REJECT"]'
  const fix = lintYaml(source).find(f => f.code === 'quic_after_geoip')!.fix!
  expect(isQuic(readRules(fix(source))[0])).toBe(true)
})
