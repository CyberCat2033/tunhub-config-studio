import { afterEach, expect, it, vi } from 'vitest'
import { CompilerClient, previewSync, type PreviewInput, type PreviewRequest, type PreviewResult } from '@/core/compilerClient'
import { availableNodes } from '@/core/proxyGroups'
import { base, daily } from './fixtures'

const input: PreviewInput = { template: daily, core: 'mihomo', proxies: availableNodes({}) }

it('runs the compiled Dart entry point without Worker and preserves request IDs', async () => {
  const client = new CompilerClient()
  const result = await client.preview({ ...input, template: base, core: 'concord', proxies: availableNodes({ core: 'concord' }) })
  expect(result).toMatchObject({ id: '1', core: 'concord', hasBlockingErrors: false })
  expect(result?.groups.at(-1)).toMatchObject({ name: 'SmartSelector', members: ['Proxy_Chain', 'RuZone'] })
  const invalid = await client.preview({ ...input, template: 'bad: [' })
  expect(invalid).toMatchObject({
    id: '2', hasBlockingErrors: true, diagnostics: [{ code: 'invalid_yaml', severity: 'error', subject: null }],
  })
  client.dispose()
})

it('round-trips both pruning reasons and explicit fallback through JS interop', () => {
  const result = previewSync({
    ...input, id: 'prune', hiddenProxies: ['VLESS-Alex_NL'], coreExcludedProxies: ['TrustTunnel-Alex_FI'],
    template: `proxy-groups:
  - {name: A, type: fallback, proxies: [VLESS-Alex_NL], empty-fallback: REJECT}
  - {name: B, type: fallback, proxies: [TrustTunnel-Alex_FI]}`,
  })
  expect(result.groups).toEqual([
    { name: 'A', members: [], complete: true, fallback: 'REJECT' },
    { name: 'B', members: [], complete: true, fallback: 'COMPATIBLE' },
  ])
  expect(result.hasBlockingErrors).toBe(true)
  expect(result.diagnostics).toContainEqual({ code: 'service_mode_group_empty', severity: 'error', subject: 'A' })
  expect(result.diagnostics).toContainEqual({ code: 'core_excluded_group_empty', severity: 'error', subject: 'B' })
})

class WorkerStub {
  constructor(public url: string) {}
  postMessage = vi.fn<(request: PreviewRequest) => void>()
  terminate = vi.fn()
  onmessage!: (event: { data: PreviewResult }) => void
  onerror!: (event: { message: string }) => void
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('debounces, discards stale IDs, and settles cancelled work', async () => {
  vi.useFakeTimers()
  const worker = new WorkerStub('/tunhub-compiler.js')
  const factory = vi.fn(() => worker)
  vi.stubGlobal('Worker', factory)
  const client = new CompilerClient(25)
  const first = client.preview(input)
  const second = client.preview(input)
  await expect(first).resolves.toBeUndefined()
  vi.advanceTimersByTime(25)
  expect(factory).toHaveBeenCalledWith('/tunhub-compiler.js')
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ ...input, id: '2' })
  const third = client.preview(input)
  await expect(second).resolves.toBeUndefined()
  vi.advanceTimersByTime(25)
  worker.onmessage({ data: previewSync({ ...input, id: '2' }) })
  worker.onmessage({ data: previewSync({ ...input, id: '3' }) })
  await expect(third).resolves.toMatchObject({ id: '3' })
  const pending = client.preview(input)
  client.dispose()
  await expect(pending).resolves.toBeUndefined()
  expect(worker.terminate).toHaveBeenCalledOnce()
  vi.runAllTimers()
  expect(worker.postMessage).toHaveBeenCalledTimes(2)
})

it('rejects worker errors, terminates the worker and allows a retry', async () => {
  vi.useFakeTimers()
  const worker = new WorkerStub('/tunhub-compiler.js')
  vi.stubGlobal('Worker', vi.fn(() => worker))
  const client = new CompilerClient(0)
  const pending = client.preview(input)
  vi.runAllTimers()
  worker.onerror({ message: 'load failed' })
  await expect(pending).rejects.toThrow('load failed')
  expect(worker.terminate).toHaveBeenCalledOnce()
  const retry = client.preview(input)
  vi.runAllTimers()
  worker.onmessage({ data: previewSync({ ...input, id: '2' }) })
  await expect(retry).resolves.toMatchObject({ id: '2' })
  client.dispose()
})
