import type { Core } from './compilerClient'
import { coversCidr, inCidr, ipVersion, matchesPort, networkPrefix } from './network'
import { isGeoIp, isQuic, type Rule } from './rules'
import { isLanNetwork, mtprotoNetworks } from './services'
import {
  appendStrings, deleteRule, findGroupLine, findKeyLine, findRuleLine, insertRule, mapping,
  parseYaml, readRules, reorderRule, replaceRule, setYamlValue, strings, type Mapping,
} from './yamlEngine'

const messages = {
  quic_after_geoip: [
    'Move the UDP 443 rejection above GeoIP to avoid a DNS lookup.',
    'Переместите блокировку UDP 443 выше GeoIP, чтобы избежать DNS-запроса.',
  ],
  rule_shadowed: [
    'An earlier rule already handles this traffic.',
    'Этот трафик уже обрабатывает правило выше.',
  ],
  missing_no_resolve_lan: [
    'Add no-resolve to avoid resolving domains during a LAN check.',
    'Добавьте no-resolve, чтобы проверка локальных адресов не вызывала DNS-запросы.',
  ],
  missing_empty_fallback_reject: [
    'Set empty-fallback to REJECT to prevent direct routing when this pool is empty.',
    'Задайте empty-fallback равным REJECT, чтобы пустая группа не выпускала трафик напрямую.',
  ],
  mtproto_sniffer_missing: [
    'Exclude Telegram MTProto subnets from TLS inspection.',
    'Исключите подсети Telegram MTProto из анализа TLS.',
  ],
  dns_bootstrap_missing_direct: [
    'Route bootstrap resolvers directly so DNS can start without the tunnel.',
    'Направьте запросы к начальным DNS-серверам напрямую для запуска без туннеля.',
  ],
  open_ports_or_lan: [
    'Disable LAN access and unused local proxy listeners.',
    'Отключите доступ из локальной сети и закройте неиспользуемые порты прокси.',
  ],
  concord_non_https_provider: [
    'Use an HTTPS provider URL for Concord.',
    'Используйте HTTPS для загрузки списков в Concord.',
  ],
  static_proxies_present: [
    'This template embeds nodes. TunHub also supplies nodes at compile time.',
    'Шаблон содержит узлы. TunHub также добавляет их при сборке профиля.',
  ],
} as const

export interface Finding {
  id: string
  code: keyof typeof messages
  severity: 'warning' | 'error'
  line: number
  en: string
  ru: string
  fix?: (yaml: string) => string
}

function bootstrapRules(dns: Mapping, rules: Rule[]) {
  const missing = new Set<string>()
  for (const key of ['default-nameserver', 'proxy-server-nameserver', 'direct-nameserver']) {
    for (const server of strings(dns[key])) {
      if (server === 'system') continue
      let host = server
      if (!ipVersion(server)) {
        try {
          host = new URL(server.includes('://') ? server : 'https://' + server).hostname.replace(/^\[|\]$/g, '')
        } catch { continue }
      }
      const version = ipVersion(host)
      const route = rules.find(r => {
        if (r.type === 'MATCH') return true
        if (version) return r.type.startsWith('IP-CIDR') && inCidr(host, r.value)
        return (r.type === 'DOMAIN' && r.value === host) ||
          (r.type === 'DOMAIN-SUFFIX' && (host === r.value || host.endsWith('.' + r.value)))
      })
      if (route?.target !== 'DIRECT') missing.add(version
        ? `${version === 4 ? 'IP-CIDR' : 'IP-CIDR6'},${host}/${version === 4 ? 32 : 128},DIRECT,no-resolve`
        : `DOMAIN,${host},DIRECT`)
    }
  }
  return [...missing]
}

function shadowDetector() {
  const seen = new Set<string>()
  const networks = new Map<string, boolean>()
  const ports: Rule[] = []
  let catchAll = false

  return (rule: Rule) => {
    const { type, value, noResolve } = rule
    const key = type + ',' + value
    if (catchAll) return true
    if (type === 'MATCH') catchAll = true
    if (type.startsWith('IP-CIDR')) {
      const prefix = networkPrefix(value)
      if (!prefix) return false
      // Check at most 129 prefixes, even for thousands of earlier subnets.
      for (let length = prefix.length; length >= 2; length--) {
        const previousNoResolve = networks.get(prefix.slice(0, length))
        if (previousNoResolve !== undefined && (!previousNoResolve || noResolve)) return true
      }
      networks.set(prefix, noResolve)
      return false
    }
    if (seen.has(key)) return true
    if (type === 'DOMAIN' || type === 'DOMAIN-SUFFIX') {
      const labels = value.split('.')
      if (labels.some((_, i) => seen.has('DOMAIN-SUFFIX,' + labels.slice(i).join('.')))) return true
    }
    if (type === 'DST-PORT' || type === 'SRC-PORT') {
      if (value.includes('-')) ports.push(rule)
      else if (ports.some(p => p.type === type && matchesPort(Number(value), p.value))) return true
    }
    seen.add(key)
    return false
  }
}

export function lintYaml(source: string, core: Core = 'mihomo'): Finding[] {
  const yaml = parseYaml(source)
  const { data, groups } = yaml
  const rules = readRules(yaml)
  const findings: Finding[] = []
  function add(code: Finding['code'], line = 1, fix?: Finding['fix']) {
    const [en, ru] = messages[code]
    const severity = code === 'concord_non_https_provider' ? 'error' : 'warning'
    findings.push({ id: code + '-' + line + '-' + findings.length, code, severity, line, en, ru, fix })
  }

  const geo = rules.findIndex(isGeoIp)
  const shadowed = shadowDetector()
  rules.forEach((rule, index) => {
    const line = findRuleLine(yaml, index)
    if (geo >= 0 && index > geo && isQuic(rule) && rule.target.startsWith('REJECT')) {
      add('quic_after_geoip', line, s => reorderRule(s, index, geo))
    }
    if (shadowed(rule)) add('rule_shadowed', line, s => deleteRule(s, index))
    if (rule.type.startsWith('IP-CIDR') && isLanNetwork(rule.value) && !rule.noResolve) {
      add('missing_no_resolve_lan', line, s => replaceRule(s, index, rule.raw + ',no-resolve'))
    }
  })

  groups.forEach((group, i) => {
    const dynamic = group['include-all-proxies'] || group['include-all'] || group['include-all-providers'] ||
      strings(group.use).length || !strings(group.proxies).length
    if (dynamic && group['empty-fallback'] !== 'REJECT') {
      add('missing_empty_fallback_reject', findGroupLine(yaml, i),
        s => setYamlValue(s, ['proxy-groups', i, 'empty-fallback'], 'REJECT'))
    }
  })

  const sniffer = mapping(data.sniffer)
  if (sniffer.enable && mapping(sniffer.sniff).TLS) {
    const skipped = strings(sniffer['skip-dst-address'])
    const missing = mtprotoNetworks.filter(range => !skipped.some(net => coversCidr(net, range)))
    if (missing.length) add('mtproto_sniffer_missing', findKeyLine(yaml, 'sniffer'),
      s => appendStrings(s, ['sniffer', 'skip-dst-address'], missing))
  }

  const dns = mapping(data.dns)
  if (dns.enable && dns['respect-rules']) {
    const missing = bootstrapRules(dns, rules)
    if (missing.length) add('dns_bootstrap_missing_direct', findKeyLine(yaml, 'dns'),
      s => missing.reduceRight((text, rule) => insertRule(text, 0, rule), s))
  }

  const exposed = ['allow-lan', 'mixed-port', 'redir-port', 'tproxy-port', 'socks-port', 'port']
    .filter(key => key === 'allow-lan' ? data[key] === true : Number(data[key]) > 0)
  if (exposed.length) add('open_ports_or_lan', findKeyLine(yaml, exposed[0]),
    s => exposed.reduce((text, key) => setYamlValue(text, [key], key === 'allow-lan' ? false : 0), s))

  if (core === 'concord') {
    for (const section of ['rule-providers', 'proxy-providers']) {
      for (const [name, provider] of Object.entries(mapping(data[section]))) {
        const { url } = mapping(provider)
        if (typeof url !== 'string' || /^https:\/\//i.test(url)) continue
        const path = [section, name, 'url']
        add('concord_non_https_provider', findKeyLine(yaml, path), /^http:\/\//i.test(url)
          ? s => setYamlValue(s, path, url.replace(/^http:/i, 'https:')) : undefined)
      }
    }
  }
  if (Array.isArray(data.proxies) && data.proxies.length) {
    add('static_proxies_present', findKeyLine(yaml, 'proxies'))
  }
  return findings
}
