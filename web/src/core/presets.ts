import defaultYml from '../../../fixtures/default.yml?raw'
import { moveServiceToLane } from './lanes'
import { isQuic } from './rules'
import { deleteRule, readRules, removeYamlKey, setYamlValue } from './yamlEngine'

function healthChecks(source: string, interval: number) {
  for (const index of [0, 1, 2]) {
    source = setYamlValue(source, ['proxy-groups', index, 'interval'], interval)
  }
  return source
}

function encryptedDns(source: string) {
  const local = ['tls://common.dot.dns.yandex.net']
  source = setYamlValue(source, ['dns', 'proxy-server-nameserver'], local)
  source = setYamlValue(source, ['dns', 'direct-nameserver'], local)
  for (const key of ['rule-set:geosite-ru', '+.ru,+.su,+.xn--p1ai']) {
    source = setYamlValue(source, ['dns', 'nameserver-policy', key], local)
  }
  return source
}

const blockAds = () => moveServiceToLane(defaultYml, 'ads', 'block')

export const presets = {
  daily: { name: 'Daily Driver — TunHub Default', yaml: defaultYml },
  ghost: {
    name: 'Ghost Mode',
    get yaml() {
      let source = moveServiceToLane(blockAds(), 'banks', 'vpn')
      source = moveServiceToLane(source, 'games', 'vpn')
      source = encryptedDns(source)
      for (const key of ['rule-set:geosite-ru', '+.ru,+.su,+.xn--p1ai']) {
        source = removeYamlKey(source, ['dns', 'nameserver-policy', key])
      }
      return source
    },
  },
  gamer: {
    name: 'Gamer',
    get yaml() {
      return healthChecks(deleteRule(defaultYml, readRules(defaultYml).findIndex(isQuic)), 120)
    },
  },
  battery: {
    name: 'Battery Saver',
    get yaml() {
      return healthChecks(encryptedDns(blockAds()), 1800)
    },
  },
  privacy: {
    name: 'Privacy',
    get yaml() {
      let source = encryptedDns(blockAds())
      source = setYamlValue(source, ['profile', 'store-fake-ip'], false)
      return setYamlValue(source, ['profile', 'store-selected'], false)
    },
  },
  dualcore: {
    name: 'Dual Core',
    get yaml() {
      // Use only the protocols available in both cores in the primary pool.
      return setYamlValue(defaultYml, ['proxy-groups', 0, 'exclude-type'], 'WireGuard|TrustTunnel|Naive')
    },
  },
} as const

export type PresetId = keyof typeof presets
