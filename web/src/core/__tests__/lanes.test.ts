import { expect, it } from 'vitest'
import { addCustomRule, moveServiceToLane, projectLanes, removeCustomRule, reorderRule, type ServiceId } from '@/core/lanes'
import { lintYaml } from '@/core/linter'
import { traceRoute } from '@/core/routeTracer'
import { isGeoRu, isQuic } from '@/core/rules'
import { parseYaml, readRules } from '@/core/yamlEngine'
import { base, daily } from './fixtures'

const card = (source: string, id: ServiceId) => projectLanes(source).find(service => service.id === id)!

it('projects only the shipped services and leaves the opt-in ads card inactive', () => {
  expect(projectLanes(daily).map(({ id, lane, active, ruleIndices }) => [id, lane, active, ruleIndices.length])).toEqual([
    ['banks', 'direct', true, 18], ['games', 'direct', true, 15], ['torrents', 'direct', true, 1],
    ['tiktok', 'vpn', true, 1], ['ads', 'direct', false, 0], ['global', 'vpn', true, 1],
  ])
  expect(card(daily, 'global').locked).toBe(true)
  expect(() => moveServiceToLane(daily, 'global', 'block')).toThrow('locked')
  expect(card(base, 'tiktok').ruleIndices).toHaveLength(7)
  expect(card(base, 'ads').lane).toBe('block')
})

it('moves exactly one TikTok rule and reverses the move', () => {
  const blocked = moveServiceToLane(daily, 'tiktok', 'block')
  expect(blocked).toBe(daily.replace('geosite-tiktok,Fallback', 'geosite-tiktok,REJECT'))
  expect(moveServiceToLane(blocked, 'tiktok', 'vpn')).toBe(daily)
  const moved = moveServiceToLane(base, 'tiktok', 'direct')
  expect(card(moved, 'tiktok').targets).toEqual(['DIRECT'])
  expect(moveServiceToLane(moved, 'tiktok', 'vpn')).toBe(base)
})

it('recognizes split actions and keeps split DNS independent', () => {
  const mixed = daily.replace('ozon.com,DIRECT', 'ozon.com,REJECT')
  expect(card(mixed, 'banks').lane).toBe('mixed')
  const moved = moveServiceToLane(mixed, 'banks', 'vpn')
  expect(card(moved, 'banks').targets).toEqual(['Fallback'])
  expect(moved.slice(0, moved.indexOf('\nrules:'))).toBe(daily.slice(0, daily.indexOf('\nrules:')))
  expect(moveServiceToLane(moved, 'banks', 'direct')).toBe(daily)
})

it('enables ads exactly once and preserves the other providers', () => {
  const source = moveServiceToLane(daily, 'ads', 'block')
  expect(moveServiceToLane(source, 'ads', 'block')).toBe(source)
  expect(parseYaml(source).data['rule-providers']).toMatchObject({
    'geosite-ads': { url: expect.stringMatching(/category-ads-all\.mrs$/), behavior: 'domain', format: 'mrs' },
    'geosite-tiktok': { format: 'mrs' },
  })
  expect(card(source, 'ads').targets).toEqual(['REJECT'])
  expect(card(source, 'ads').ruleIndices[0]).toBeLessThan(readRules(source).findIndex(isGeoRu))
  expect(traceRoute(source, 'doubleclick.net').route.finalTarget).toBe('REJECT')
})

it.each([
  ['discord.com', 'DOMAIN-SUFFIX,discord.com,REJECT', 'cdn.discord.com'],
  ['https://netflix.com/watch', 'DOMAIN-SUFFIX,netflix.com,REJECT', 'netflix.com'],
  ['1.2.3.4', 'IP-CIDR,1.2.3.4/32,REJECT,no-resolve', '1.2.3.4'],
  ['10.99.0.1', 'IP-CIDR,10.99.0.1/32,REJECT,no-resolve', '10.99.0.1'],
  ['10.20.0.0/16', 'IP-CIDR,10.20.0.0/16,REJECT,no-resolve', '10.20.25.30'],
  ['2a01::1', 'IP-CIDR6,2a01::1/128,REJECT,no-resolve', '[2a01::1]:80'],
  ['port:25565', 'DST-PORT,25565,REJECT', 'minecraft.net:25565'],
  ['udp:8080', 'AND,((NETWORK,udp),(DST-PORT,8080)),REJECT', 'site.net:8080/udp'],
])('round-trips an effective custom rule for %s', (input, raw, probe) => {
  const source = addCustomRule(daily, input, 'block')
  const custom = projectLanes(source).find(service => service.customRule?.raw === raw)!
  expect(custom.lane).toBe('block')
  expect(custom.ruleIndices[0]).toBeLessThan(readRules(source).findIndex(isGeoRu))
  expect(traceRoute(source, probe).rule.index).toBe(custom.ruleIndices[0])
  expect(traceRoute(moveServiceToLane(source, custom.id, 'direct'), probe).route.finalTarget).toBe('DIRECT')
  expect(removeCustomRule(source, custom.ruleIndices[0])).toBe(daily)
})

it('allows UDP 443 overrides before the existing QUIC rule', () => {
  const source = addCustomRule(daily, 'udp:443', 'vpn')
  expect(traceRoute(source, 'example.org:443/udp').rule.target).toBe('Fallback')
  expect(projectLanes(source).find(c => c.customRule)?.lane).toBe('vpn')
})

it('projects existing non-standard matchers and protects standard rules from custom deletion', () => {
  const source = 'rules: ["DOMAIN,a.test,X", "DOMAIN-KEYWORD,game,X", "IP-CIDR6,2001:db8::/32,DIRECT,no-resolve", "MATCH,X"]'
  expect(projectLanes(source).filter(c => c.customRule)).toHaveLength(3)
  expect(() => removeCustomRule(daily, 0)).toThrow()
  for (const bad of ['10.0.0.1/33', 'port:0', 'udp:65536', 'x,DIRECT', 'a\n- MATCH,DIRECT']) {
    expect(() => addCustomRule(daily, bad, 'direct')).toThrow()
  }
})

it('restores QUIC above GeoIP, including both comment blocks', () => {
  const rules = readRules(daily)
  const moved = reorderRule(daily, rules.findIndex(isQuic), rules.findIndex(isGeoRu))
  expect(traceRoute(moved, 'youtube.com:443/udp').rule.dnsBeforeMatch).toBe(true)
  const finding = lintYaml(moved).find(f => f.code === 'quic_after_geoip')!
  expect(finding.line).toBe(moved.split('\n').findIndex(l => l.includes('NETWORK,udp')) + 1)
  expect(finding.fix!(moved)).toBe(daily)
})
