import { domainMatches, inCidr, ipVersion, matchesPort, parseProbeInput, type Probe } from './network'
import { resolveGroup, type PoolState } from './proxyGroups'
import type { Condition } from './rules'
import { aiSuffixes, cnSuffixes, irSuffixes, mtprotoNetworks, telegramSuffixes, hasSuffix, ruSuffixes, tiktokSuffixes } from './services'
import { findRuleLine, mapping, parseYaml, readRules, strings, type Mapping, type ParsedYaml } from './yamlEngine'

export { parseProbeInput, type Probe } from './network'

export interface SimState extends PoolState {
  sourcePort?: number
  resolvedIp?: string
  ruleSetOverrides?: Readonly<Record<string, boolean>>
}

function lookupHosts(hosts: Mapping, probe: Probe, dns: Mapping) {
  if (probe.isIp || dns['use-hosts'] === false) return { pattern: undefined, addresses: [] }
  const pattern = Object.keys(hosts).find(key => key === probe.host) ??
    Object.keys(hosts).find(key => domainMatches(probe.host, key))
  return { pattern, addresses: pattern ? strings(hosts[pattern]) : [] }
}

function fakeIpStep(dns: Mapping, probe: Probe, staticHost: boolean) {
  const pattern = strings(dns['fake-ip-filter']).find(key => domainMatches(probe.host, key))
  const excluded = dns['fake-ip-filter-mode'] === 'whitelist' ? !pattern : !!pattern
  const enabled = dns.enable === true && dns['enhanced-mode'] === 'fake-ip' &&
    !probe.isIp && !excluded && !staticHost
  // Illustrative, stable address. No access to the running core's lease table.
  const range = String(dns['fake-ip-range'] ?? '198.18.0.1/16')
  const octets = range.split('/')[0].split('.')
  const hash = Array.from(probe.host).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 253, 0)
  const candidate = [...octets.slice(0, 3), hash + 2].join('.')
  return { enabled, pattern, address: enabled && inCidr(candidate, range) ? candidate : undefined }
}

function sniffStep(sniffer: Mapping, probe: Probe, address?: string) {
  if (!sniffer.enable) return { active: false, reason: 'disabled' }
  const cidr = strings(sniffer['skip-dst-address']).find(range => address && inCidr(address, range))
  if (cidr) return { active: false, reason: 'skip-dst-address', match: cidr }
  const domain = strings(sniffer['skip-domain']).find(pattern => !probe.isIp && domainMatches(probe.host, pattern))
  if (domain) return { active: false, reason: 'skip-domain', match: domain }
  if (probe.isIp && !sniffer['parse-pure-ip']) return { active: false, reason: 'pure-ip' }

  for (const [protocol, options] of Object.entries(mapping(sniffer.sniff))) {
    if ((protocol === 'QUIC') !== (probe.network === 'udp')) continue
    const ports = mapping(options).ports
    if (Array.isArray(ports) && ports.some(p => matchesPort(probe.port, p))) {
      return { active: true, reason: 'port', match: protocol }
    }
  }
  return { active: false, reason: 'port_not_configured' }
}

function transport(server: string) {
  if (server.startsWith('tls://')) return 'DoT'
  if (server.startsWith('https://')) return 'DoH'
  if (server.startsWith('quic://')) return 'DoQ'
  return server === 'system' ? 'system' : 'plain'
}

type RuleSetMatch = (name: string, address?: string) => boolean | undefined

function dnsStep(dns: Mapping, probe: Probe, staticHost: boolean, direct: boolean, ruleSet: RuleSetMatch) {
  const respectRules = dns['respect-rules'] === true
  const result = (source: string, servers: string[], policy?: string) => ({
    source, servers, policy, respectRules, transports: servers.map(transport),
  })
  if (probe.isIp || staticHost || !dns.enable) {
    return result(probe.isIp ? 'literal' : staticHost ? 'hosts' : 'disabled', [])
  }
  const directServers = direct ? strings(dns['direct-nameserver']) : []
  if (!directServers.length || dns['direct-nameserver-follow-policy']) {
    const policies = Object.entries(mapping(dns['nameserver-policy']))
    // Explicit domain entries take precedence over a remote rule-set policy.
    for (const [key, servers] of policies) {
      if (!key.startsWith('rule-set:') && key.split(',').some(p => domainMatches(probe.host, p))) {
        return result('nameserver-policy', strings(servers), key)
      }
    }
    for (const [key, servers] of policies) {
      if (key.startsWith('rule-set:') && key.slice(9).split(',').some(name => ruleSet(name.trim()))) {
        return result('nameserver-policy', strings(servers), key)
      }
    }
  }
  return directServers.length ? result('direct-nameserver', directServers) : result('nameserver', strings(dns.nameserver))
}

// A sample hit is still a prediction. Only a supplied override can settle
// membership in a remote list. Unknown inside NOT must not become true.
function representative(name: string, probe: Probe, address?: string): boolean | undefined {
  switch (name) {
    case 'geosite-cn': return hasSuffix(probe.host, cnSuffixes) || undefined
    case 'geosite-ir': return hasSuffix(probe.host, irSuffixes) || undefined
    case 'geosite-ai': return hasSuffix(probe.host, aiSuffixes) || undefined
    case 'geosite-apple-cn': return hasSuffix(probe.host, ['apple.com.cn', 'icloud.com.cn', 'apple.cn', 'icloud.cn']) || undefined
    case 'geosite-telegram': return hasSuffix(probe.host, telegramSuffixes) || undefined
    case 'geosite-google': return hasSuffix(probe.host, ['google.com', 'gstatic.com', 'googleapis.com']) || undefined
    case 'geosite-discord': return hasSuffix(probe.host, ['discord.com', 'discord.gg', 'discordapp.com']) || undefined
    case 'geosite-youtube': return hasSuffix(probe.host, ['youtube.com', 'youtu.be', 'googlevideo.com']) || undefined
    case 'geoip-telegram': return address && mtprotoNetworks.some(net => inCidr(address, net)) || undefined
    case 'geoip-cn': return address && ['223.5.5.0/24', '119.29.29.0/24', '180.101.49.0/24', '114.114.114.0/24', '220.181.0.0/16']
      .some(net => inCidr(address, net)) || undefined
    case 'geoip-ir': return address && ['5.160.0.0/16', '185.143.232.0/22', '178.22.122.0/24', '94.182.0.0/16']
      .some(net => inCidr(address, net)) || undefined
    case 'geosite-ru': return hasSuffix(probe.host, ruSuffixes) || undefined
    case 'geosite-tiktok': return hasSuffix(probe.host, tiktokSuffixes) || undefined
    case 'geosite-ads': return hasSuffix(probe.host, [
      'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
    ]) || undefined
    case 'geoip-ru': return address && ['77.88.0.0/18', '5.255.192.0/18', '77.239.122.0/24']
      .some(cidr => inCidr(address, cidr)) || undefined
  }
}

function evaluateRules(
  yaml: ParsedYaml, probe: Probe, state: SimState, address: string | undefined,
  ruleSet: RuleSetMatch, reasons: Set<string>,
) {
  const providers = mapping(yaml.data['rule-providers'])
  const rules = readRules(yaml)
  let dnsTriggeredBy: number | undefined
  let index = 0

  function matches(c: Condition, noResolve = false): boolean | undefined {
    const { type, value, operands } = c
    const skipDns = noResolve || c.noResolve
    const domain = value.toLowerCase()
    switch (type) {
      case 'MATCH': return true
      case 'DOMAIN': return !probe.isIp && probe.host === domain
      case 'DOMAIN-SUFFIX': return !probe.isIp && hasSuffix(probe.host, [domain])
      case 'DOMAIN-KEYWORD': return !probe.isIp && probe.host.includes(domain)
      case 'NETWORK': return probe.network === domain
      case 'DST-PORT': return matchesPort(probe.port, value)
      case 'SRC-PORT':
        if (state.sourcePort !== undefined) return matchesPort(state.sourcePort, value)
        reasons.add('source_port_unknown')
        return undefined
      case 'AND':
      case 'OR': {
        if (!operands.length) return undefined
        const shortCircuit = type === 'OR'
        let unknown = false
        for (const operand of operands) {
          const result = matches(operand, skipDns)
          if (result === shortCircuit) return result
          if (result === undefined) unknown = true
        }
        return unknown ? undefined : !shortCircuit
      }
      case 'NOT': {
        if (operands.length !== 1) return undefined
        const result = matches(operands[0], skipDns)
        return result === undefined ? undefined : !result
      }
    }

    const behavior = mapping(providers[value]).behavior
    const ipRule = ['GEOIP', 'IP-CIDR', 'IP-CIDR6'].includes(type) ||
      (type === 'RULE-SET' && (behavior === 'ipcidr' || value.startsWith('geoip-')))
    if (ipRule && !address) {
      if (skipDns && dnsTriggeredBy === undefined) return false
      dnsTriggeredBy ??= index
      address = state.resolvedIp
    }
    if (type === 'RULE-SET') {
      if (probe.isIp && (behavior === 'domain' || value.startsWith('geosite-'))) return false
      return ruleSet(value, address)
    }
    if (type === 'GEOIP' || type === 'GEOSITE') return ruleSet(type.toLowerCase() + '-' + domain, address)
    if (type === 'IP-CIDR' || type === 'IP-CIDR6') {
      if (address) return inCidr(address, value)
      reasons.add('resolved_ip_unknown')
      return undefined
    }
    reasons.add('unsupported_rule:' + type)
    return undefined
  }

  for (; index < rules.length; index++) {
    if (matches(rules[index])) break
  }
  const winner = rules[index]
  return {
    index: winner ? index : -1,
    line: winner ? findRuleLine(yaml, index) : undefined,
    raw: winner?.raw, target: winner?.target, dnsTriggeredBy,
    dnsBeforeMatch: dnsTriggeredBy !== undefined && dnsTriggeredBy < index,
  }
}

export function traceRoute(source: string | ParsedYaml, input: Probe | string, state: SimState = {}) {
  const yaml = typeof source === 'string' ? parseYaml(source) : source
  const probe = typeof input === 'string' ? parseProbeInput(input) : input
  const reasons = new Set<string>()
  const ruleSet: RuleSetMatch = (name, address) => {
    const override = state.ruleSetOverrides?.[name]
    if (typeof override === 'boolean') return override
    reasons.add('offline_rule_set:' + name)
    return representative(name, probe, address)
  }

  const config = mapping(yaml.data.dns)
  const hosts = lookupHosts(mapping(yaml.data.hosts), probe, config)
  const address = probe.isIp ? probe.host : hosts.addresses.find(ip => ipVersion(ip))
  const fakeIp = fakeIpStep(config, probe, !!hosts.pattern)
  const sniffer = sniffStep(mapping(yaml.data.sniffer), probe, address)
  // Resolve the direct DNS branch after we know which route won.
  const rule = evaluateRules(yaml, probe, state, address, ruleSet, reasons)
  const route = resolveGroup(yaml.groups, rule.target ?? 'DIRECT', state)
  if (route.conditionalReason) reasons.add(route.conditionalReason)
  const dns = dnsStep(config, probe, !!hosts.pattern, route.finalTarget === 'DIRECT', ruleSet)
  return { probe, hosts, fakeIp, sniffer, dns, rule, route, conditionalReason: [...reasons].join(', ') || undefined }
}
