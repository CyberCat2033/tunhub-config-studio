import type { Explanation } from './catalog'
import type { TargetLane } from './lanes'
import { ipVersion, parseProbeInput } from './network'
import { compileFilter } from './proxyGroups'
import { applyRegion, detectRegion, metaProvider, regionFor, vpnTarget, type RegionId } from './regions'
import {
  appendGroup, deleteRules, ensureRuleProvider, insertRules, mapping, parseYaml, readRules,
  removeGroup, removeRuleProvider, type Mapping,
} from './yamlEngine'

export const packByteLimit = 524288
interface Provider {
  name: string
  url: string
  path: string
  behavior: 'domain' | 'ipcidr'
  lane: TargetLane
}
interface Domain { host: string; lane: TargetLane }
export interface ExtensionPack {
  schemaVersion: 1
  format: 'tunhub-extension-pack'
  id: string
  name: Explanation
  description: Explanation
  region?: RegionId
  providers?: Provider[]
  domains?: Domain[]
  filter?: string
}

function check(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new Error('Invalid pack · ' + detail)
}

const forbidden = new Set(['__proto__', 'constructor', 'prototype'])
function record(value: unknown, allowed: string[]): Mapping {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype, 'expected an object')
  for (const key of Object.keys(value)) check(!forbidden.has(key) && allowed.includes(key), 'unknown field ' + key)
  return value as Mapping
}

function plain(value: unknown): asserts value is string {
  check(typeof value === 'string' && value.trim() && value.length <= 280 && !/[<>\p{Cc}]/u.test(value),
    'use plain text, 1–280 characters')
}

function bilingual(value: unknown) {
  const text = record(value, ['en', 'ru'])
  plain(text.en)
  plain(text.ru)
}

function identifier(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/i.test(value) && !forbidden.has(value), 'unsafe identifier')
}

function validateProvider(p: Mapping) {
  identifier(p.name)
  check(p.behavior === 'domain' || p.behavior === 'ipcidr', 'provider behavior')
  check(typeof p.path === 'string' && /^\.\/[A-Za-z0-9._-]{1,64}\.(mrs|yaml|list)$/.test(p.path), 'unsafe relative path')
  check(typeof p.url === 'string' && /^https:\/\/[^\s\\@?#]+\.(mrs|yaml)$/.test(p.url), 'use an HTTPS .mrs or .yaml URL')
  const url = new URL(p.url)
  check(!url.username && !url.password && !ipVersion(url.hostname.replace(/^\[|\]$/g, '')) &&
    url.hostname.includes('.') && url.pathname.match(/\.(mrs|yaml)$/), 'provider hostname or file')
}

export function validateExtensionPack(input: unknown): ExtensionPack {
  const json = typeof input === 'string' ? input : JSON.stringify(input)
  check(json && new TextEncoder().encode(json).length <= packByteLimit, 'maximum 524288 bytes')
  const pack = record(typeof input === 'string' ? JSON.parse(json) : input,
    ['schemaVersion', 'format', 'id', 'name', 'description', 'region', 'providers', 'domains', 'filter'])
  check(pack.schemaVersion === 1 && pack.format === 'tunhub-extension-pack', 'expected extension-pack-v1')
  identifier(pack.id)
  bilingual(pack.name)
  bilingual(pack.description)
  if ('region' in pack) check(['ru', 'cn', 'ir', 'global'].some(id => id === pack.region), 'unknown region')
  if ('filter' in pack) {
    check(typeof pack.filter === 'string' && pack.filter.length > 0, 'empty filter')
    try { compileFilter(pack.filter, 128) } catch { throw new Error('Invalid pack · unsupported filter') }
  }
  const names = new Set<string>()
  const paths = new Set<string>()
  for (const key of ['providers', 'domains'] as const) {
    if (!(key in pack)) continue
    const list = pack[key]
    check(Array.isArray(list) && list.length <= (key === 'providers' ? 16 : 1024), 'invalid ' + key)
    for (const item of list) {
      const row = record(item, key === 'domains' ? ['host', 'lane'] : ['name', 'url', 'path', 'behavior', 'lane'])
      check(row.lane === 'vpn' || row.lane === 'block' || row.lane === 'direct', 'unknown lane')
      if (key === 'providers') {
        validateProvider(row)
        check(!paths.has(item.path) && !names.has(item.name), 'duplicate provider')
        names.add(item.name)
        paths.add(item.path)
      } else {
        plain(row.host)
        const probe = parseProbeInput(row.host)
        check(!probe.isIp && probe.host === row.host && !names.has(row.host), 'expected a unique domain')
        names.add(row.host)
      }
    }
  }
  check(names.size || pack.region, 'add a domain, provider or region')
  return pack as unknown as ExtensionPack
}

export const builtInPacks: ExtensionPack[] = [
  {
    id: 'china-gfw', name: { en: 'China GFW Split Pack', ru: 'Раздельный доступ в Китае' }, region: 'cn',
    description: { en: 'Keep domestic apps local with AliDNS. Route foreign sites through the VPN.',
      ru: 'Китайские приложения работают напрямую через AliDNS, зарубежные сайты — через VPN.' },
  },
  {
    id: 'iran', name: { en: 'Iran Split Pack', ru: 'Раздельный доступ в Иране' }, region: 'ir',
    description: { en: 'Keep Iranian services local and use the VPN for foreign sites.',
      ru: 'Иранские сервисы работают напрямую, зарубежные сайты — через VPN.' },
  },
  {
    id: 'ai-dev', name: { en: 'AI & Dev Tools Pack', ru: 'ИИ и инструменты разработки' },
    description: { en: 'Send AI assistants, GitHub and npm through Smart VPN.',
      ru: 'Помощники ИИ, GitHub и npm подключаются через VPN.' },
    providers: [{ name: 'geosite-ai', url: metaProvider('geosite-ai', 'category-ai-!cn').url,
      path: './geosite_ai.mrs', lane: 'vpn', behavior: 'domain' }],
    domains: ['github.com', 'npmjs.com', 'npmjs.org'].map(host => ({ host, lane: 'vpn' })),
  },
].map(pack => validateExtensionPack({ schemaVersion: 1, format: 'tunhub-extension-pack', ...pack }))

function packRules(pack: ExtensionPack, vpn: string) {
  const target = (lane: TargetLane) => lane === 'direct' ? 'DIRECT' : lane === 'block' ? 'REJECT' :
    pack.filter ? 'Pack-' + pack.id : vpn
  return [
    ...pack.domains?.map(d => 'DOMAIN-SUFFIX,' + d.host + ',' + target(d.lane)) ?? [],
    ...pack.providers?.map(p => 'RULE-SET,' + p.name + ',' + target(p.lane)) ?? [],
  ]
}

export function applyExtensionPack(source: string, input: unknown): string {
  const pack = validateExtensionPack(input)
  if (pack.region) source = applyRegion(source, pack.region)
  const yaml = parseYaml(source)
  if (pack.filter) {
    const name = 'Pack-' + pack.id
    check(!yaml.groups.some(g => g.name === name), 'group already exists')
    source = appendGroup(source, { name, type: 'select', 'include-all-proxies': true,
      filter: pack.filter, 'empty-fallback': 'REJECT' })
  }
  const providers = mapping(yaml.data['rule-providers'])
  for (const { name, url, path, behavior } of pack.providers ?? []) {
    const existing = mapping(providers[name])
    check(!Object.hasOwn(providers, name) || existing.url === url && existing.behavior === behavior, 'provider name conflict')
    check(!Object.entries(providers).some(([id, p]) => id !== name && mapping(p).path === path), 'provider path conflict')
    source = ensureRuleProvider(source, name, {
      type: 'http', url, path, behavior, format: url.endsWith('.mrs') ? 'mrs' : 'yaml', interval: 86400,
    })
  }
  const existing = new Set(readRules(yaml).map(r => r.raw))
  const next = insertRules(source, 0, packRules(pack, vpnTarget(yaml)).filter(raw => !existing.has(raw)))
  parseYaml(next)
  return next
}

export interface EnabledPack { pack: ExtensionPack; before: string; after: string }

// Exact rollback when possible. After other edits remove only this pack's contributions.
export function disableExtensionPack(source: string, { pack, before, after }: EnabledPack) {
  if (source === after) return before
  const prior = parseYaml(before)
  const previous = new Set(readRules(prior).map(r => r.raw))
  const added = new Set(packRules(pack, vpnTarget(prior)).filter(raw => !previous.has(raw)))
  source = deleteRules(source, readRules(source).flatMap((r, i) => added.has(r.raw) ? [i] : []))
  for (const p of pack.providers ?? []) {
    if (!prior.doc.hasIn(['rule-providers', p.name]) && !readRules(source).some(r => r.value === p.name)) {
      source = removeRuleProvider(source, p.name)
    }
  }
  if (pack.filter) source = removeGroup(source, 'Pack-' + pack.id)
  if (pack.region && detectRegion(source) === pack.region) {
    source = applyRegion(source, regionFor(detectRegion(prior)))
  }
  return source
}
