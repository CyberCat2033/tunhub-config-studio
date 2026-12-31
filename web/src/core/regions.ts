import { isGeoIp, isQuic, quicReject, type Rule } from './rules'
import {
  aiSuffixes, cnSuffixes, gameSuffixes, irSuffixes, ruSuffixes, telegramSuffixes,
} from './services'
import {
  deleteRules, ensureRuleProvider, insertRules, parseYaml, readRules, removeRuleProvider,
  removeYamlKey, setYamlValue, updateRuleTarget, type ParsedYaml,
} from './yamlEngine'

export function metaProvider(name: string, file = name.slice(name.indexOf('-') + 1)) {
  const ip = name.startsWith('geoip-')
  const directory = ip ? 'geoip' : 'geosite'
  return {
    type: 'http', behavior: ip ? 'ipcidr' : 'domain', format: 'mrs', interval: 86400,
    url: 'https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/' + directory + '/' + file + '.mrs',
    path: './' + name.replaceAll('-', '_') + '.mrs',
  } as const
}

export const curatedProviderPacks = [
  ['geosite-ads', 'Ads & Trackers', 'category-ads-all', 'REJECT'],
  ['geosite-ai', 'AI assistants', 'category-ai-!cn'],
  ['geosite-youtube', 'YouTube'],
  ['geosite-telegram', 'Telegram'],
  ['geosite-google', 'Google'],
  ['geosite-discord', 'Discord'],
  ['geosite-apple-cn', 'Apple China', 'apple-cn', 'DIRECT'],
  ['geosite-tiktok', 'TikTok'],
].map(([id, name, file, target]) => ({ id, name, provider: metaProvider(id, file), target }))

export function vpnTarget(yaml: ParsedYaml) {
  const target = readRules(yaml).find(r => r.type === 'MATCH')?.target
  if (target && !['DIRECT', 'COMPATIBLE', 'REJECT', 'REJECT-DROP', 'PASS'].includes(target)) return target
  const group = yaml.groups.find(g => g.name === 'Fallback') ?? [...yaml.groups].reverse().find(g => !g.hidden)
  if (typeof group?.name !== 'string') throw new Error('missing_vpn_group')
  return group.name
}

export function toggleProviderPack(source: string, id: string, enabled: boolean) {
  const pack = curatedProviderPacks.find(p => p.id === id)
  if (!pack) throw new Error('unknown_pack')
  const yaml = parseYaml(source)
  const rules = readRules(yaml)
  const indices = rules.flatMap((r, i) => r.type === 'RULE-SET' && r.value === id ? [i] : [])
  if (!enabled) return removeRuleProvider(deleteRules(yaml, indices), id)
  const next = ensureRuleProvider(yaml, id, pack.provider)
  if (indices.length) return next
  const index = rules.findIndex(r => r.type === 'RULE-SET' || r.type === 'MATCH' || isQuic(r) || isGeoIp(r))
  return insertRules(next, index < 0 ? rules.length : index, ['RULE-SET,' + id + ',' + (pack.target || vpnTarget(yaml))])
}

export interface Region {
  id: string
  name: string
  suffixes: string[]
  splitDns: string[]
  probes: string[]
  providers: Record<string, ReturnType<typeof metaProvider>>
}

export function buildCustomRegion(isoCode: string, opts: { splitDns?: string | string[] } = {}): Region {
  if (!/^[a-z]{2}$/i.test(isoCode)) throw new Error('invalid_country_code')
  const id = isoCode.toLowerCase()
  const splitDns = [opts.splitDns ?? []].flat()
  if (splitDns.some(s => !/^(?:(?:https|tls):\/\/)?[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9._/-]*)?$/i.test(s))) {
    throw new Error('invalid_resolver')
  }
  return {
    id, name: 'Local Region (' + id.toUpperCase() + ')', suffixes: [id], splitDns,
    probes: ['example.' + id, 'google.com', 't.me'],
    providers: {
      ['geosite-' + id]: metaProvider('geosite-' + id, ['ru', 'ir'].includes(id) ? 'category-' + id : id),
      ['geoip-' + id]: metaProvider('geoip-' + id),
    },
  }
}

const yandex = 'https://common.dot.dns.yandex.net/dns-query'
const ali = 'https://dns.alidns.com/dns-query'
export const neutralDns = ['tls://cloudflare-dns.com', 'tls://dns.google']
const resolvers = {
  ru: { hosts: ['common.dot.dns.yandex.net'], ips: ['77.88.8.8', '77.88.8.1'], direct: [yandex, '77.88.8.8'] },
  cn: { hosts: ['dns.alidns.com'], ips: ['223.5.5.5', '119.29.29.29'], direct: [ali, '223.5.5.5', '119.29.29.29'] },
  neutral: { hosts: ['dns.google', 'cloudflare-dns.com'], ips: ['1.1.1.1', '8.8.8.8'], direct: neutralDns },
}
function bootstrap(id: string) {
  return id === 'ru' || id === 'cn' ? resolvers[id] : resolvers.neutral
}
const china = buildCustomRegion('cn')
export const regions = {
  ru: { ...buildCustomRegion('ru'), name: 'Russia', suffixes: ruSuffixes, splitDns: [yandex],
    probes: ['gosuslugi.ru', 'tiktok.com', 'steamcontent.com'] },
  cn: { ...china, name: 'China GFW', suffixes: cnSuffixes, splitDns: resolvers.cn.direct,
    providers: { ...china.providers, 'geosite-apple-cn': metaProvider('geosite-apple-cn') },
    probes: ['baidu.com', 'bilibili.com', 'github.com'] },
  ir: { ...buildCustomRegion('ir'), name: 'Iran', suffixes: irSuffixes, splitDns: neutralDns,
    probes: ['digikala.com', 'aparat.com', 'shaparak.ir'] },
  global: { id: 'global', name: 'Global All-VPN', suffixes: [], splitDns: [], providers: {},
    probes: ['openai.com', 'youtube.com', 't.me'] },
} satisfies Record<string, Region>
export type RegionId = keyof typeof regions

export function detectRegion(input: string | ParsedYaml): string {
  const rules = readRules(input)
  for (const prefix of ['geoip-', 'geosite-']) {
    const match = rules.find(r => r.type === 'RULE-SET' && r.value.startsWith(prefix) &&
      /^[a-z]{2}$/.test(r.value.slice(prefix.length)) && r.value !== 'geosite-ai')
    if (match) return match.value.slice(prefix.length)
  }
  return 'global'
}

export function regionFor(id: string): Region {
  return Object.hasOwn(regions, id) ? regions[id as RegionId] : buildCustomRegion(id)
}

export function localRule(rule: Rule, region: Region) {
  if (rule.type === 'RULE-SET') return Object.hasOwn(region.providers, rule.value)
  return rule.type === 'DOMAIN-SUFFIX' && region.suffixes.includes(rule.value)
}

export function bootstrapRule(rule: Rule, id: string) {
  const { hosts, ips } = bootstrap(id)
  return rule.target === 'DIRECT' && (rule.type === 'DOMAIN' && hosts.includes(rule.value) ||
    rule.type === 'IP-CIDR' && ips.some(ip => rule.value === ip + '/32'))
}

const foreign = ['youtube.com', 'youtu.be', 'google.com', 'github.com', ...aiSuffixes, ...telegramSuffixes]
// Keep foreign web sessions on the VPN even if the resolved CDN is domestic.
const foreignWeb = 'AND,((NETWORK,tcp),(OR,(' + foreign.map(h => '(DOMAIN-SUFFIX,' + h + ')').join(',') + ')))'
const policyKeys = (id: string) => ['rule-set:geosite-' + id, id === 'ru' ? '+.ru,+.su,+.xn--p1ai' : '+.' + id]

function regionalDns(source: string, old: Region, region: Region) {
  const { id, splitDns } = region
  // Custom split resolvers are scoped to their policy, never used to bootstrap the tunnel.
  const { hosts, ips, direct } = bootstrap(id)
  const policy = ['dns', 'nameserver-policy']
  for (const key of policyKeys(old.id)) source = removeYamlKey(source, [...policy, key])
  if (old.id === 'ru' || old.id === 'cn') {
    source = removeYamlKey(source, ['hosts', bootstrap(old.id).hosts[0]])
  }
  if (hosts.length === 1) source = setYamlValue(source, ['hosts', hosts[0]], ips)
  for (const [key, value] of Object.entries({
    'default-nameserver': ips, 'proxy-server-nameserver': direct,
    'direct-nameserver': direct, 'direct-nameserver-follow-policy': true, nameserver: neutralDns,
  })) source = setYamlValue(source, ['dns', key], value)
  if (splitDns.length) {
    for (const key of policyKeys(id)) source = setYamlValue(source, [...policy, key], splitDns)
  }
  return insertRules(source, 0, [
    ...hosts.map(host => 'DOMAIN,' + host + ',DIRECT'),
    ...ips.map(ip => 'IP-CIDR,' + ip + '/32,DIRECT,no-resolve'),
  ])
}

export function applyRegion(source: string, selection: RegionId | Region) {
  const region = typeof selection === 'string' ? regions[selection] : selection
  const yaml = parseYaml(source)
  const old = regionFor(detectRegion(yaml))
  const vpn = vpnTarget(yaml)
  const rules = readRules(yaml)
  const global = region.id === 'global'
  const split = region.id === 'cn' || region.id === 'ir'
  const remove = rules.flatMap((r, i) => localRule(r, old) || bootstrapRule(r, old.id) ||
    (r.type === 'RULE-SET' && Object.hasOwn(region.providers, r.value)) ||
    r.raw.startsWith(foreignWeb + ',') ||
    isQuic(r) && r.target.startsWith('REJECT') ? [i] : [])
  source = deleteRules(yaml, remove)
  for (const name of Object.keys(old.providers)) source = removeRuleProvider(source, name)
  for (const [name, provider] of Object.entries(region.providers)) source = ensureRuleProvider(source, name, provider)
  source = regionalDns(source, old, region)
  const current = readRules(source)
  const match = current.findIndex(r => r.type === 'MATCH')
  const standard = current.flatMap((r, i) => (r.type === 'DOMAIN-SUFFIX' && gameSuffixes.includes(r.value)) ||
    (r.type === 'DST-PORT' && r.value === '6881-6889') ? [i] : [])
  if (global || old.id === 'global') source = updateRuleTarget(source, standard, global ? vpn : 'DIRECT')
  if (match >= 0) source = updateRuleTarget(source, match, vpn)
  if (region.id === 'ru') {
    const tiktok = current.findIndex(r => r.type === 'RULE-SET' && r.value === 'geosite-tiktok')
    if (tiktok >= 0) source = updateRuleTarget(source, tiktok, vpn)
    else source = toggleProviderPack(source, 'geosite-tiktok', true)
  }
  const remaining = readRules(source)
  const at = remaining.findIndex(r => r.type === 'MATCH' || isGeoIp(r))
  const domainRules = region.suffixes.map(host => 'DOMAIN-SUFFIX,' + host + ',DIRECT')
  const sets = Object.keys(region.providers).filter(name => name.startsWith('geosite-')).reverse()
  const extra = split ? [foreignWeb + ',' + vpn] : []
  source = insertRules(source, at < 0 ? remaining.length : at, [
    ...domainRules, ...sets.map(name => 'RULE-SET,' + name + ',DIRECT'),
    quicReject, ...extra, ...(!global ? ['RULE-SET,geoip-' + region.id + ',DIRECT'] : []),
    ...(match < 0 ? ['MATCH,' + vpn] : []),
  ])
  return yaml.data.proxies == null ? setYamlValue(source, ['proxies'], []) : source
}
