import { describe, expect, it } from 'vitest'
import { moveServiceToLane } from '@/core/lanes'
import {
  appendStrings, deleteRule, ensureRuleProvider, exportYaml, findGroupLine, findKeyLine, findRuleLine,
  findSectionLine, insertRule, parseYaml, readRules, removeRuleProvider, removeYamlKey, reorderRule,
  setYamlValue, updateRuleTarget,
} from '@/core/yamlEngine'
import { base, daily } from './fixtures'

describe('source fidelity and safety', () => {
  for (const [name, source] of Object.entries({ daily, base, windows: '\uFEFF' + daily.trimEnd().replaceAll('\n', '\r\n') })) {
    it('round-trips ' + name + ' byte for byte', () => {
      expect(exportYaml(parseYaml(source).source, 'exact')).toBe(source)
    })
  }

  it('only replaces the target in a quoted rule and preserves unknown data', () => {
    const source = [
      'future: {key: "#literal"}  # keep', 'rules:', "  - 'RULE-SET,geosite-tiktok,  Smart' # note",
      '  - MATCH,Smart', '',
    ].join('\r\n')
    expect(moveServiceToLane(source, 'tiktok', 'block')).toBe(source.replace('  Smart', '  REJECT'))
  })

  it.each([
    'a: &x 1\nb: *x', 'a: &x hello', 'x: *a', 'a: 1\na: 2', 'nested: {a: 1, "a": 2}',
    'a: {<<: {foo: 1}}', '"<<": {}', 'x: !!str 2', 'x: !tool hi', 'y: ! value',
    'x: 1\n---\nx: 2', 'x: .inf', '- list', '2: value', 'a: ' + '['.repeat(32) + ']'.repeat(32),
  ])('rejects unsafe input %s', source => {
    expect(() => parseYaml(source)).toThrow()
  })

  it('bounds bytes, collections and parser events', () => {
    const max = 'x: #' + 'я'.repeat(131070)
    expect(parseYaml(max).data).toEqual({ x: null })
    expect(() => parseYaml(max + '!')).toThrow('template_size_limit')
    expect(() => parseYaml('a: ' + '['.repeat(31) + ']'.repeat(31))).not.toThrow()
    expect(() => parseYaml('a: [' + '1,'.repeat(40000) + ']')).toThrow('template_node_limit')
  })

  it('removes only actual comments and localizes section notes without changing data', () => {
    const original = 'custom: "#keep" # remove\nbody: |\n  # literal\n' + daily
    const clean = exportYaml(original, 'clean')
    expect(clean).toContain('#keep')
    expect(clean).toContain('# literal')
    expect(clean).not.toContain('# remove')
    expect(clean).not.toContain('Telegram (MTProto')
    const en = exportYaml(original, 'commented-en')
    const ru = exportYaml(original, 'commented-ru')
    expect(en).toContain('# Rules')
    expect(ru).toContain('# Правила')
    const data = parseYaml(original).data
    for (const output of [clean, en, ru]) expect(parseYaml(output).data).toEqual(data)
  })
})

describe('patching and X-Ray positions', () => {
  it('resolves group, key, section and rule lines from the same document', () => {
    const yaml = parseYaml(daily)
    const lines = daily.split('\n')
    expect(findSectionLine(yaml, 'tun')).toBe(lines.indexOf('tun:') + 1)
    expect(findKeyLine(yaml, 'tun.mtu')).toBe(lines.indexOf('  mtu: 1420') + 1)
    expect(findGroupLine(yaml, 'AmneziaWG')).toBe(lines.indexOf('  - name: AmneziaWG') + 1)
    expect(findRuleLine(yaml, 0)).toBe(lines.indexOf('  - DOMAIN,common.dot.dns.yandex.net,DIRECT') + 1)
    expect(findRuleLine(yaml, 999)).toBeUndefined()
    expect(findKeyLine(yaml, ['hosts', 'dns.google'])).toBeDefined()
  })

  it('patches fields, appends lists and creates missing paths without formatting neighbors', () => {
    let source = setYamlValue(daily, ['tun', 'mtu'], 1380)
    expect(source).toBe(daily.replace('mtu: 1420', 'mtu: 1380'))
    source = setYamlValue(source, ['dns', 'nameserver-policy', '+.example.org'], ['system'])
    source = setYamlValue(source, ['proxy-groups', 2, 'empty-fallback'], 'REJECT')
    source = appendStrings(source, ['sniffer', 'skip-domain'], ['+.example.org'])
    source = setYamlValue(source, ['sniffer', 'sniff', 'QUIC', 'ports'], [443])
    const { data } = parseYaml(source)
    expect(data.dns).toMatchObject({ 'nameserver-policy': { '+.example.org': ['system'] } })
    expect(data.sniffer).toMatchObject({ sniff: { QUIC: { ports: [443] } }, 'skip-domain': expect.arrayContaining(['+.example.org']) })
    expect(data['proxy-groups']).toMatchObject([{}, {}, { 'empty-fallback': 'REJECT' }])
    expect(source).toContain('# Telegram (MTProto не TLS)')
  })

  it('adds and removes a provider without touching another section', () => {
    for (const original of [daily, 'rules: []\n', 'rule-providers: {kept: {type: file}}\nrules: []\n']) {
      const updated = ensureRuleProvider(original, 'ads', { format: 'mrs' })
      expect(parseYaml(updated).data['rule-providers']).toMatchObject({ ads: { format: 'mrs' } })
      expect(ensureRuleProvider(updated, 'ads', { format: 'text' })).toBe(updated)
      expect(parseYaml(removeRuleProvider(updated, 'ads')).data).toEqual(parseYaml(original).data)
    }
  })

  it('handles flow collections and no final newline', () => {
    let source = 'tun: {enable: true, mtu: 1400}\nrules: ["DOMAIN,a,DIRECT", "MATCH,X"] # tail'
    source = removeYamlKey(source, ['tun', 'mtu'])
    source = insertRule(source, 1, 'IP-CIDR,1.2.3.4/32,DIRECT,no-resolve')
    source = updateRuleTarget(source, 1, 'REJECT')
    source = reorderRule(source, 1, 0)
    source = deleteRule(source, 1)
    expect(parseYaml(source).data).toEqual({
      tun: { enable: true }, rules: ['IP-CIDR,1.2.3.4/32,REJECT,no-resolve', 'MATCH,X'],
    })
    expect(source.endsWith('# tail')).toBe(true)
  })

  it('carries comments on reorder, handles the last item and restores the original', () => {
    const source = 'rules:\r\n  # first\r\n  - DOMAIN,a,DIRECT # keep\r\n  - MATCH,X'
    const moved = reorderRule(source, 0, 1)
    expect(moved).toBe('rules:\r\n  - MATCH,X\r\n  # first\r\n  - DOMAIN,a,DIRECT # keep')
    expect(reorderRule(moved, 1, 0)).toBe(source)
    expect(readRules(deleteRule(deleteRule(moved, 0), 0))).toEqual([])
  })
})

it('patches a literal block action without losing the scalar header comment', () => {
  const source = 'rules:\n  - |- # override\n    RULE-SET,geosite-tiktok,Fallback\n  - MATCH,Fallback\n'
  expect(updateRuleTarget(source, 0, 'REJECT')).toBe(source.replace('tiktok,Fallback', 'tiktok,REJECT'))
})
