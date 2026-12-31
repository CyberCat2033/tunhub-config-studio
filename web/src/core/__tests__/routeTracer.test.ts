import { expect, it } from 'vitest'
import { addCustomRule } from '@/core/lanes'
import { inCidr } from '@/core/network'
import { simulatedNodes } from '@/core/proxyGroups'
import { parseProbeInput, traceRoute } from '@/core/routeTracer'
import { setYamlValue } from '@/core/yamlEngine'
import { base, daily } from './fixtures'

it.each([
  ['youtube.com', 'youtube.com', null, 443, 'tcp'],
  ['https://GOSUSLUGI.ru/login', 'gosuslugi.ru', null, 443, 'tcp'],
  ['http://example.org/a', 'example.org', null, 80, 'tcp'],
  ['discord.com:443/udp', 'discord.com', null, 443, 'udp'],
  ['149.154.167.50:443', '149.154.167.50', 4, 443, 'tcp'],
  ['192.168.1.5', '192.168.1.5', 4, 443, 'tcp'],
  ['[2a01::1]:443', '2a01::1', 6, 443, 'tcp'],
  ['2a01::1', '2a01::1', 6, 443, 'tcp'],
])('normalizes %s', (raw, host, ipVersion, port, network) => {
  const probe = parseProbeInput(String(raw))
  expect(probe).toMatchObject({ host, ipVersion, isIp: !!ipVersion, port, network })
  expect(parseProbeInput(probe.normalized)).toEqual(probe)
})

it('matches a Russian suffix directly and selects Yandex DoH by policy', () => {
  const result = traceRoute(daily, 'https://gosuslugi.ru/login')
  expect(result.rule.raw).toBe('DOMAIN-SUFFIX,ru,DIRECT')
  expect(result.route.finalTarget).toBe('DIRECT')
  expect(result.dns).toMatchObject({
    respectRules: true, source: 'nameserver-policy', transports: ['DoH'],
    servers: ['https://common.dot.dns.yandex.net/dns-query'],
  })
  expect(result.rule.dnsBeforeMatch).toBe(false)
})

it('shows all six steps and a conditional offline result on the global route', () => {
  const result = traceRoute(daily, parseProbeInput('youtube.com'))
  expect(result.hosts.addresses).toEqual([])
  expect(result.fakeIp.address).toMatch(/^198\.18\.0\.\d+$/)
  expect(result.sniffer).toMatchObject({ active: true, match: 'TLS' })
  expect(result.dns.transports).toEqual(['DoT', 'DoT'])
  expect(result.rule).toMatchObject({ raw: 'MATCH,Fallback', dnsBeforeMatch: true })
  expect(daily.split('\n')[result.rule.line! - 1]).toBe('  - MATCH,Fallback')
  expect(result.route.chain).toEqual(['Fallback', 'Fast_Nodes', 'VLESS-Alex_NL'])
  expect(result.conditionalReason).toContain('geoip-ru')
})

it('rejects UDP 443 before GeoIP or any lookup and traces a direct CDN', () => {
  const result = traceRoute(daily, 'youtube.com:443/udp')
  expect(result.route.finalTarget).toBe('REJECT')
  expect(result.rule.dnsTriggeredBy).toBeUndefined()
  expect(result.sniffer.active).toBe(false)
  const steam = traceRoute(daily, 'steamcontent.com')
  expect(steam.route.finalTarget).toBe('DIRECT')
  expect(steam.dns.source).toBe('direct-nameserver')
  expect(steam.dns.servers[0]).toContain('yandex')
})

it('respects host mappings, wildcard labels, exact exclusions, and skip-domain', () => {
  const google = traceRoute(daily, 'dns.google')
  expect(google.hosts.addresses).toEqual(['8.8.8.8', '8.8.4.4'])
  expect(google.fakeIp.enabled).toBe(false)
  expect(google.dns.source).toBe('hosts')
  expect(google.rule.dnsTriggeredBy).toBeUndefined()
  for (const host of ['lan', 'printer.lan', 'time.android.com', 'stun.example.net', 'captive.apple.com']) {
    expect(traceRoute(daily, host).fakeIp.enabled).toBe(false)
  }
  expect(traceRoute(daily, 'time.x.y.com').fakeIp.enabled).toBe(true)
  expect(traceRoute(daily, 'captive.apple.com').sniffer.reason).toBe('skip-domain')
  expect(traceRoute(daily, 'printer.lan').dns.transports).toEqual(['system'])
})

it('uses actual IPv4 and IPv6 CIDR boundaries for MTProto and LAN addresses', () => {
  const telegram = traceRoute(daily, '149.154.167.50:443')
  expect(telegram.sniffer).toMatchObject({ active: false, reason: 'skip-dst-address', match: '149.154.160.0/20' })
  expect(traceRoute(daily, '149.154.176.0').sniffer.active).toBe(true)
  expect(traceRoute(daily, '192.168.1.5').route.finalTarget).toBe('DIRECT')
  expect(traceRoute(daily, '[fd23:45::1]:443').sniffer.match).toBe('fc00::/7')
  expect(traceRoute(daily, '[fd23:45::1]:443').rule.raw).toContain('IP-CIDR6')
  expect(inCidr('fe80::1', 'fc00::/7')).toBe(false)
  expect(inCidr('::ffff:192.168.0.1', '::ffff:c0a8:0/112')).toBe(true)
  expect(inCidr('127.0.0.1', '::/0')).toBe(false)
})

it('evaluates a live custom domain above GeoIP', () => {
  const changed = addCustomRule(daily, 'discord.com', 'direct')
  expect(traceRoute(changed, 'discord.com').rule).toMatchObject({
    target: 'DIRECT', raw: 'DOMAIN-SUFFIX,discord.com,DIRECT', dnsBeforeMatch: false,
  })
})

it('uses representative sets, but explicit positive and negative overrides win', () => {
  expect(traceRoute(daily, 'tiktok.com').rule.raw).toBe('RULE-SET,geosite-tiktok,Fallback')
  expect(traceRoute(daily, '77.88.10.1').rule.raw).toBe('RULE-SET,geoip-ru,DIRECT')
  expect(traceRoute(base, 'doubleclick.net').rule.target).toBe('REJECT')
  const ruleSetOverrides = { 'geosite-tiktok': false, 'geosite-ru': true, 'geoip-ru': false }
  const override = traceRoute(daily, 'tiktok.com', { ruleSetOverrides })
  expect(override.rule.raw).toBe('RULE-SET,geosite-ru,DIRECT')
  expect(override.conditionalReason).toBeUndefined()
  expect(override.dns.policy).toBe('rule-set:geosite-ru')
  const unknown = traceRoute('rules: ["NOT,((RULE-SET,remote)),DIRECT", "MATCH,REJECT"]', 'a.org')
  expect(unknown.rule.target).toBe('REJECT')
  expect(unknown.conditionalReason).toContain('remote')
})

it('handles nested logic, source and destination ranges, keywords and no-resolve', () => {
  const source = `rules:
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  - AND,((OR,((DOMAIN-KEYWORD,chat),(SRC-PORT,3000-3010))),(NOT,((NETWORK,udp))),(DST-PORT,440-445)),REJECT
  - IP-CIDR,1.2.3.0/24,DIRECT
  - MATCH,REJECT-DROP`
  expect(traceRoute(source, 'chat.app').rule.index).toBe(1)
  expect(traceRoute(source, 'abc.com', { sourcePort: 3001 }).rule.index).toBe(1)
  const result = traceRoute(source, 'chat.app:443/udp', { resolvedIp: '1.2.3.4' })
  expect(result.rule).toMatchObject({ index: 2, dnsTriggeredBy: 2, dnsBeforeMatch: false })
  expect(traceRoute(source, 'chat.app:450').rule).toMatchObject({ index: 3, dnsTriggeredBy: 2, dnsBeforeMatch: true })
  expect(traceRoute(daily, 'example.com:6889').rule.target).toBe('DIRECT')
})

it('filters unsupported nodes per core and respects online switches', () => {
  const online = { 'VLESS-Alex_NL': false }
  expect(traceRoute(daily, 'youtube.com', { online }).route.finalTarget).toBe('TrustTunnel-Alex_FI')
  expect(traceRoute(daily, 'youtube.com', { online, core: 'concord' }).route.finalTarget).toBe('Naive-Alex_SE')
  const filtered = setYamlValue(daily, ['proxy-groups', 0, 'filter'], '^TrustTunnel-')
  expect(traceRoute(filtered, 'youtube.com', { core: 'concord' }).route.finalTarget).toBe('AmneziaWG-Alex_DE')
})

it('fails over when fast nodes are pruned and distinguishes rejection from an implicit direct leak', () => {
  const result = traceRoute(daily, 'youtube.com', { emptyFastPool: true })
  expect(result.route.chain).toEqual(['Fallback', 'AmneziaWG', 'AmneziaWG-Alex_DE'])
  const empty = { emptyFastPool: true, emptyAwgPool: true }
  expect(traceRoute(daily, 'youtube.com', empty).route).toMatchObject({
    finalTarget: 'REJECT', emptyFallback: 'REJECT', leaked: false,
  })
  const unsafe = daily.replaceAll('    empty-fallback: REJECT\n', '')
  expect(traceRoute(unsafe, 'youtube.com', empty).route).toMatchObject({
    finalTarget: 'DIRECT', emptyFallback: 'COMPATIBLE', leaked: true,
  })
})

it('retries the first offline member of a nonempty fallback instead of using empty-fallback', () => {
  const online = Object.fromEntries(simulatedNodes.map(node => [node.name, false]))
  const result = traceRoute(daily, 'youtube.com', { online })
  expect(result.route).toMatchObject({
    lastResortRetry: true, online: false, finalTarget: 'VLESS-Alex_NL', leaked: false,
  })
  expect(result.route.emptyFallback).toBeUndefined()
  expect(traceRoute(daily, 'youtube.com', { online: { ...online, 'AmneziaWG-Alex_DE': true } })
    .route.finalTarget).toBe('AmneziaWG-Alex_DE')
})
