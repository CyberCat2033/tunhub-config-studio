import { expect, it } from 'vitest'
import { applyExtensionPack, builtInPacks, disableExtensionPack, validateExtensionPack } from '../extensionPacks'
import { compilerInput } from '../proxyGroups'
import { previewSync } from '../compilerClient'
import { traceRoute } from '../routeTracer'
import { daily } from './fixtures'

const ai = builtInPacks[2]
const provider = ai.providers![0]

it.each(builtInPacks)('imports, applies and disables $id on both cores', pack => {
  const after = applyExtensionPack(daily, JSON.stringify(pack))
  for (const core of ['mihomo', 'concord'] as const) {
    expect(previewSync({ ...compilerInput(after, { core }), id: 'preview' }).hasBlockingErrors).toBe(false)
  }
  expect(disableExtensionPack(after, { before: daily, after, pack })).toBe(daily)
})

it.each(['http://example.org/a.mrs','https://user@domain.org/p.yaml','https://127.0.0.1/p.mrs',
  'https://[::1]/p.yaml','file:///tmp/p.yaml','https://0x7f000001/pack.mrs','https://domain.org/a.js'])(
  'rejects unsafe URLs %s', url => {
    expect(() => validateExtensionPack({ ...ai, providers: [{ ...provider, url }] })).toThrow()
  })

it.each(['__proto__', 'constructor', 'prototype', 'extra'])('rejects nested keys %s', key => {
  const json = JSON.stringify(ai).replace('"en":', '"' + key + '":{},"en":')
  expect(() => applyExtensionPack(daily, json)).toThrow('unknown field')
})

it.each([{ schemaVersion: 2 }, { format: 'arbitrary' }, { filter: 'x'.repeat(129) }, { filter: '(a+)+' },
  { name: { en: '<img>', ru: 'ok' } }, { description: { en: 'text\n', ru: 'ok' } },
  { name: { en: 'x'.repeat(281), ru: 'ok' } }, { providers: [{ ...provider, path: './../file.mrs' }] }])(
  'rejects invalid pack %#', fields => expect(() => validateExtensionPack({ ...ai, ...fields })).toThrow())

it('counts UTF-8 bytes before parsing, including whitespace', () => {
  expect(() => validateExtensionPack('я'.repeat(262145))).toThrow('524288')
})

it('applies bounded filters and removes only pack contributions after edits', () => {
  const pack = { ...ai, filter: '(?i)^VLESS-' }
  const after = applyExtensionPack(daily, pack)
  expect(traceRoute(after, 'github.com').route.chain).toEqual(['Pack-ai-dev', 'VLESS-Alex_NL'])
  const restored = disableExtensionPack(after + '# my note\n', { pack, before: daily, after })
  expect(restored).toContain('# my note')
  expect(restored).not.toContain('Pack-ai-dev')
  expect(restored).not.toContain('geosite-ai')
})
