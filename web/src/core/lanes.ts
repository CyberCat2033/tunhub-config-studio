import { bootstrapRule, detectRegion, localRule, metaProvider, regionFor, vpnTarget, type Region } from './regions'
import { coversCidr, inCidr, ipVersion, matchesPort, parseProbeInput } from './network'
import { isGeoIp, isQuic, parseRule, type Rule } from './rules'
import { gameSuffixes, hasSuffix, lanDomains, lanNetworks, tiktokSuffixes } from './services'
import {
  deleteRule, ensureRuleProvider, findRuleLine, insertRule, parseYaml, readRules, updateRuleTarget,
  type ParsedYaml,
} from './yamlEngine'

export { detectRegion } from './regions'
export { reorderRule } from './yamlEngine'

const services = ['banks', 'games', 'torrents', 'tiktok', 'ads', 'global'] as const
export type Service = typeof services[number]
export type ServiceId = Service | `custom:${number}`
export type TargetLane = 'direct' | 'vpn' | 'block'
export type Lane = TargetLane | 'mixed'

export interface ServiceCard {
  id: ServiceId
  lane: Lane
  active: boolean
  locked: boolean
  ruleIndices: number[]
  lines: number[]
  targets: string[]
  customRule?: Rule
}

const adsProvider = metaProvider('geosite-ads', 'category-ads-all')

export function laneOf(target: string): TargetLane {
  if (target === 'DIRECT' || target === 'COMPATIBLE') return 'direct'
  return ['REJECT', 'REJECT-DROP'].includes(target) ? 'block' : 'vpn'
}

function action(yaml: ParsedYaml, lane: TargetLane): string {
  if (lane === 'block') return 'REJECT'
  if (lane === 'direct') return 'DIRECT'
  return vpnTarget(yaml)
}

function classify(rule: Rule, index: number, region: Region): ServiceId | undefined {
  const { type, value } = rule
  if (type === 'MATCH') return 'global'
  if (bootstrapRule(rule, region.id)) return
  if (localRule(rule, region)) return 'banks'
  if (type === 'RULE-SET') {
    if (value === 'geosite-tiktok') return 'tiktok'
    if (value === 'geosite-ads') return 'ads'
    return `custom:${index}`
  }
  if (type === 'DST-PORT' && value === '6881-6889') return 'torrents'
  if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
    const host = value.toLowerCase()
    if (lanDomains.includes(host)) return
    if (hasSuffix(host, gameSuffixes)) return 'games'
    if (hasSuffix(host, tiktokSuffixes)) return 'tiktok'
  }
  if (type === 'DOMAIN-KEYWORD' && value.toLowerCase() === 'tiktok') return 'tiktok'
  if (type.startsWith('IP-CIDR') && lanNetworks.includes(value)) return
  const networkPort = type === 'AND' && rule.operands.length === 2 &&
    rule.operands.some(c => c.type === 'NETWORK') && rule.operands.some(c => c.type === 'DST-PORT')
  if (['DOMAIN', 'DOMAIN-SUFFIX', 'DOMAIN-KEYWORD', 'IP-CIDR', 'IP-CIDR6', 'DST-PORT'].includes(type) ||
      (networkPort && !(isQuic(rule) && rule.target === 'REJECT'))) return `custom:${index}`
}

export function projectLanes(source: string | ParsedYaml): ServiceCard[] {
  const yaml = typeof source === 'string' ? parseYaml(source) : source
  const region = regionFor(detectRegion(yaml))
  const rules = readRules(yaml)
  const cards = new Map<ServiceId, number[]>(services.map(id => [id, []]))
  rules.forEach((rule, index) => {
    const id = classify(rule, index, region)
    if (!id) return
    if (!cards.has(id)) cards.set(id, [])
    cards.get(id)!.push(index)
  })
  return Array.from(cards, ([id, ruleIndices]) => {
    const targets = [...new Set(ruleIndices.map(i => rules[i].target))]
    const lanes = new Set(targets.map(laneOf))
    return {
      id, ruleIndices, targets, active: ruleIndices.length > 0, locked: id === 'global',
      lines: ruleIndices.map(i => findRuleLine(yaml, i)!),
      lane: lanes.size > 1 ? 'mixed' : targets.length ? laneOf(targets[0]) : 'direct',
      customRule: id.startsWith('custom:') ? rules[ruleIndices[0]] : undefined,
    }
  })
}

function insertionIndex(rules: Rule[], custom?: Rule) {
  const index = rules.findIndex(rule => {
    if (rule.type === 'MATCH' || isGeoIp(rule) || isQuic(rule)) return true
    if (!custom) return false
    if (rule.type === 'RULE-SET') return true
    if (rule.type === custom.type && rule.value === custom.value) return true
    if (rule.type === custom.type && rule.type.startsWith('IP-CIDR')) {
      return coversCidr(rule.value, custom.value)
    }
    if (rule.type === 'DOMAIN' && custom.type === 'DOMAIN-SUFFIX' && rule.value === custom.value) return true
    if (rule.type === 'DOMAIN-SUFFIX' && custom.type === 'DOMAIN-SUFFIX') return hasSuffix(custom.value, [rule.value])
    if (rule.type === 'DST-PORT') {
      const port = custom.operands.find(c => c.type === 'DST-PORT')?.value ?? custom.value
      return matchesPort(+port, rule.value)
    }
    return false
  })
  return index < 0 ? rules.length : index
}

export function moveServiceToLane(source: string, id: ServiceId, lane: TargetLane): string {
  if (id === 'global') throw new Error('locked_service')
  const yaml = parseYaml(source)
  const rules = readRules(yaml)
  const region = regionFor(detectRegion(yaml))
  const indices = rules.flatMap((rule, i) => classify(rule, i, region) === id ? [i] : [])
  const target = action(yaml, lane)
  if (id === 'ads') {
    if (!indices.length && lane === 'direct') return source
    const withProvider = ensureRuleProvider(yaml, 'geosite-ads', adsProvider)
    if (!indices.length) return insertRule(withProvider, insertionIndex(rules), 'RULE-SET,geosite-ads,' + target)
    return updateRuleTarget(withProvider, indices, target)
  }
  if (!indices.length) throw new Error('missing_service')
  return updateRuleTarget(yaml, indices, target)
}

function customRule(input: string, target: string) {
  const text = input.trim()
  const port = /^(port|udp|tcp):(\d+)$/i.exec(text)
  if (port) {
    const network = port[1].toLowerCase()
    const n = Number(port[2])
    if (n < 1 || n > 65535) throw new Error('invalid_port')
    return network === 'port' ? `DST-PORT,${n},${target}` : `AND,((NETWORK,${network}),(DST-PORT,${n})),${target}`
  }
  const address = text.split('/')[0]
  const version = ipVersion(address)
  if (version) {
    if (!inCidr(address, text)) throw new Error('invalid_cidr')
    const cidr = text.includes('/') ? text : text + (version === 4 ? '/32' : '/128')
    return `${version === 4 ? 'IP-CIDR' : 'IP-CIDR6'},${cidr},${target},no-resolve`
  }
  const probe = parseProbeInput(text)
  if (probe.isIp) return customRule(probe.host, target)
  return `DOMAIN-SUFFIX,${probe.host},${target}`
}

export function addCustomRule(source: string, input: string, lane: TargetLane) {
  const yaml = parseYaml(source)
  const rules = readRules(yaml)
  const raw = customRule(input, action(yaml, lane))
  const condition = parseRule(raw)
  const existing = rules.findIndex(r => r.type === condition.type && r.value === condition.value)
  if (existing >= 0 && !isQuic(condition) && !bootstrapRule(rules[existing], detectRegion(yaml))) {
    return updateRuleTarget(yaml, existing, condition.target)
  }
  const index = insertionIndex(rules, condition)
  return rules[index]?.raw === raw ? source : insertRule(yaml, index, raw)
}

export function removeCustomRule(source: string, ruleIndex: number) {
  const yaml = parseYaml(source)
  const rule = readRules(yaml)[ruleIndex]
  if (!rule || classify(rule, ruleIndex, regionFor(detectRegion(yaml))) !== `custom:${ruleIndex}`) throw new RangeError('not_custom_rule')
  return deleteRule(yaml, ruleIndex)
}
