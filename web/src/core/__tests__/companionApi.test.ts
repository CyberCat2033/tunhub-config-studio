import { expect, it, vi, afterEach } from 'vitest'
import { fetchCompanionMeta, validateWithCore, applyTunHubSession, saveToTunHubTemplates } from '../companionApi'
import { compilerInput } from '../proxyGroups'
import { previewSync } from '../compilerClient'
import { traceRoute } from '../routeTracer'
import { daily } from './fixtures'

afterEach(() => {
  vi.unstubAllGlobals()
  history.replaceState(null, '', '/')
})

it('fails quietly on static hosting and sends the token only in headers', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ ok: true, json: () => ({ status: 'valid' }) })
  vi.stubGlobal('fetch', fetch)
  expect(await fetchCompanionMeta()).toEqual({ connected: false })
  history.replaceState(null, '', '/?token=sample')
  await validateWithCore('yaml', 'concord')
  await saveToTunHubTemplates('name', 'yaml')
  await applyTunHubSession('yaml', 'summary')
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/meta','/api/validate','/api/templates/save','/api/session/apply'])
  const options = fetch.mock.calls[1][1]
  expect(options.headers.get('Authorization')).toBe('Bearer sample')
  expect(JSON.parse(options.body)).toEqual({ yaml: 'yaml', core: 'concord', fetchProviders: false })
})

it('filters custom servers consistently with the Dart preview and prunes service mode only', () => {
  const state = {
    customNodes: [{ name: 'A', type: 'VLESS' }, { name: 'B', type: 'VLESS' }, { name: 'C', type: 'Naive' }],
    serviceMode: { A: true }, online: { B: false },
  } as const
  const result = previewSync({ ...compilerInput(daily, state), id: 'sandbox' })
  expect(result.groups[0].members).toEqual(['B'])
  expect(traceRoute(daily, 'youtube.com', state).route.lastResortRetry).toBe(true)
})

it('normalizes the AmneziaWG display name to the compiler type and exposes explicit direct leaks', () => {
  const state = { customNodes: [{ name: 'AmneziaWG-Reserve', type: 'AmneziaWG' }] } as const
  expect(compilerInput(daily, state).proxies[0].type).toBe('WireGuard')
  expect(traceRoute(daily, 'youtube.com', state).route.chain).toContain('AmneziaWG')
  const unsafe = daily.replace('empty-fallback: REJECT', 'empty-fallback: DIRECT')
  expect(traceRoute(unsafe, 'youtube.com', state).route.leaked).toBe(true)
})
