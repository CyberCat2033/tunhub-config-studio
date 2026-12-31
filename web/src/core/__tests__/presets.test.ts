import { expect, it } from 'vitest'
import { catalog } from '@/core/catalog'
import { previewSync } from '@/core/compilerClient'
import { projectLanes } from '@/core/lanes'
import { lintYaml } from '@/core/linter'
import { presets } from '@/core/presets'
import { availableNodes } from '@/core/proxyGroups'
import { parseYaml } from '@/core/yamlEngine'
import { base, daily } from './fixtures'

it('ships the exact default and six distinct starter profiles', () => {
  expect(presets.daily.yaml).toBe(daily)
  expect(new Set(Object.values(presets).map(p => p.yaml)).size).toBe(6)
  expect(projectLanes(presets.ghost.yaml).find(card => card.id === 'banks')?.lane).toBe('vpn')
  expect(presets.gamer.yaml).not.toContain('NETWORK,udp')
  expect(presets.battery.yaml).toContain('interval: 1800')
})

for (const [id, preset] of Object.entries(presets)) {
  for (const core of ['mihomo', 'concord'] as const) {
    it(`${id} passes Studio and the compiled Dart worker on ${core}`, () => {
      const template = preset.yaml
      expect(parseYaml(template).groups).toHaveLength(3)
      expect(lintYaml(template, core)).toEqual([])
      const result = previewSync({ id, core, template, proxies: availableNodes({ core }) })
      expect(result).toMatchObject({ id, core, targetCore: 'mihomo-v1.19.34', hasBlockingErrors: false })
      expect(result.groups[0].members).toContain('VLESS-Alex_NL')
      expect(result.diagnostics).toEqual([])
    })
  }
}

it('explains every field in both fixtures, protection switches, service cards and labs', () => {
  for (const source of [daily, base]) {
    const { data, groups } = parseYaml(source)
    for (const key of ['tun', 'dns', 'sniffer', 'proxy-groups'] as const) {
      for (const object of key === 'proxy-groups' ? groups : [data[key]]) {
        for (const field of Object.keys(object as object)) expect(Object.hasOwn(catalog[key], field)).toBe(true)
      }
    }
  }
  expect(Object.keys(catalog.explainers)).toEqual(['fakeip', 'dot', 'quic', 'noleak', 'mtproto'])
  for (const section of Object.values(catalog)) {
    for (const entry of Object.values(section)) {
      expect(entry.en.length).toBeGreaterThan(10)
      expect(entry.ru).toMatch(/[а-я]/i)
    }
  }
})
