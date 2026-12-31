import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { builtInPacks } from '@/core/extensionPacks'
import App from '../App'

// jsdom has no layout implementation for CodeMirror's text ranges.
Range.prototype.getClientRects = () => document.body.getClientRects()
Range.prototype.getBoundingClientRect = () => new DOMRect()

beforeEach(() => {
  // Node's Web Storage global can mask jsdom's implementation.
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const input = 'Domain, IP or port'

it('renders Traffic Studio without network requests and supports keyboard navigation', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  expect(screen.getByText('Traffic Studio')).toBeInTheDocument()
  expect(screen.getAllByRole('tab')).toHaveLength(6)
  fireEvent.keyDown(window, { key: '/' })
  expect(screen.getByLabelText(input)).toHaveFocus()
  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByRole('dialog')).toHaveTextContent('Keyboard Shortcuts')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})

it('moves TikTok to Block and supports undo and redo', () => {
  render(<App />)
  const block = screen.getByRole('region', { name: 'Block Shield' })
  const card = () => within(block).queryByRole('article', { name: 'TikTok' })
  click('Move TikTok to Block')
  expect(card()).toBeInTheDocument()
  expect(screen.getByText('tiktok.com → REJECT')).toBeInTheDocument()
  click('Undo')
  expect(card()).toBeNull()
  fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
  expect(card()).toBeInTheDocument()
})

it('traces discord.com and overrides its route', () => {
  render(<App />)
  type(input, 'discord.com')
  click('Trace')
  expect(screen.getByText(/Trace breakdown · discord.com:443/)).toBeVisible()
  expect(screen.getByText(/Winning Rule #/)).toBeVisible()
  click('Override discord.com → Block')
  expect(screen.getByText('DOMAIN-SUFFIX,discord.com,REJECT')).toBeInTheDocument()
})

it('switches region to China and traces baidu.com through AliDNS', () => {
  render(<App />)
  type('Quick region', 'cn')
  expect(screen.getByText('China Domestic Apps')).toBeInTheDocument()
  type(input, 'baidu.com')
  click('Trace')
  expect(screen.getByText(/https:\/\/dns.alidns.com/)).toBeInTheDocument()
  expect(screen.getByText('DOMAIN-SUFFIX,baidu.com,DIRECT')).toBeInTheDocument()
  expect(screen.getByText(/Offline estimate/)).toBeInTheDocument()
})

it('opens CodeMirror on the trace line and shows a diff', async () => {
  render(<App />)
  type(input, 'discord.com')
  click('Trace')
  click('Override discord.com → Block')
  click('Open in X-Ray YAML')
  const dialog = await screen.findByRole('dialog', { name: 'X-Ray YAML' }, { timeout: 4000 })
  expect(within(dialog).getByLabelText('Edit YAML')).toBeInTheDocument()
  click('Diff vs Default')
  expect(dialog.querySelector('.add')).toHaveTextContent('discord.com')
  click('Close · Esc')
})

it.each(['__proto__', 'http://'])('rejects malicious JSON containing %s', invalid => {
  render(<App />)
  tab('Extensions')
  const json = JSON.stringify(builtInPacks[2]).replace('ai-dev', 'unsafe-pack')
  type('Extension pack JSON', invalid === '__proto__' ? json.replace('{', '{"__proto__":{},') : json.replace('https://', invalid))
  click('Import pack')
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid pack')
  expect(screen.getAllByRole('switch')).toHaveLength(3)
})

it('creates a validated custom pack, toggles it, and persists the selection', () => {
  const app = render(<App />)
  tab('Extensions')
  click('Create My Own Pack')
  type('Domains', 'tool.example')
  expect(screen.getByText('Valid extension-pack-v1')).toBeVisible()
  click('Save custom pack')
  fireEvent.click(screen.getByRole('switch', { name: 'My sites' }))
  app.unmount()
  render(<App />)
  tab('Extensions')
  expect(screen.getByRole('switch', { name: 'My sites' })).toBeChecked()
  fireEvent.click(screen.getByRole('switch', { name: 'My sites' }))
  tab('Traffic Lanes')
  expect(screen.queryByRole('article', { name: 'tool.example' })).toBeNull()
})

it('shows live compiler resolution for both cores and responds to empty pools', async () => {
  render(<App />)
  click('Empty Fast Pool')
  expect(screen.getByText('youtube.com → AmneziaWG-Alex_DE')).toBeVisible()
  tab('Groups & Sandbox')
  expect(await screen.findAllByText('No blocking errors')).toHaveLength(2)
  expect(screen.getAllByText(/→ REJECT/)).toHaveLength(2)
  click('+ Add server')
  expect(screen.getByLabelText('Server 5 name')).toBeInTheDocument()
})

it('plays all six labs, switches language and updates the protection verdict', () => {
  render(<App />)
  tab('How It Works · Animated')
  click('Explain: EN')
  expect(screen.getByText(/виртуальный адрес/)).toBeInTheDocument()
  const labs = screen.getByRole('tabpanel').querySelectorAll('.exp-tab')
  expect(labs.length).toBe(6)
  labs.forEach(button => {
    fireEvent.click(button)
    click('Try breaking it / compare')
    expect(screen.getByRole('button', { name: 'Restore example' })).toBeInTheDocument()
  })
  tab('Protection & Speed')
  fireEvent.click(screen.getByRole('switch', { name: 'No-Leak Shield' }))
  expect(screen.getByText('Caution: Leak Risk!')).toBeVisible()
})

it('uses an active local session and requires explicit provider fetch opt-in', async () => {
  window.history.replaceState(null, '', '/?token=studio')
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: () => ({
    session: { active: true, proxies: [{ name: 'Local VLESS', type: 'VLESS' }] },
  }) }).mockResolvedValue({ ok: true, json: () => ({ status: 'valid', code: 'valid' }) })
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  expect(await screen.findByText(/Connected to TunHub/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Local VLESS' })).toBeInTheDocument()
  tab('Groups & Sandbox')
  expect(await screen.findByRole('checkbox')).not.toBeChecked()
  click('Verify with native core')
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(JSON.parse(fetch.mock.calls[1][1].body).fetchProviders).toBe(false)
  expect(await screen.findByText(/mihomo · valid/)).toBeInTheDocument()
})

it('uses the session core and finishes on a 204 without reconnecting', async () => {
  window.history.replaceState(null, '', '/?token=studio')
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: () => ({
    session: { active: true, targetCore: 'concord', proxies: [
      { id: 'Mock-1', name: 'Mock-1', type: 'VLESS', core: 'mihomo' },
    ] },
  }) }).mockResolvedValueOnce({ ok: true, status: 204 })
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  await screen.findByText(/Connected to TunHub/)
  expect(screen.getByLabelText('Core')).toHaveValue('concord')
  expect(screen.queryByRole('button', { name: 'Mock-1' })).toBeNull()
  click('Apply & Return to TunHub')
  expect(await screen.findByText(/Applied to TunHub — you can close this tab/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /Apply & Return/ })).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][0]).toBe('/api/session/apply')
})

it('runs a batch scenario and reroutes only one row', () => {
  render(<App />)
  click('Test Multiple')
  click('Great Firewall China')
  const table = within(screen.getByRole('table'))
  expect(table.getAllByRole('row')).toHaveLength(6)
  fireEvent.click(table.getByRole('button', { name: 'Override baidu.com → Block' }))
  expect(table.getAllByRole('row')[1]).toHaveTextContent('REJECT / REJECT')
})

it('switches recipes, saves a snapshot and restores it after another change', () => {
  render(<App />)
  tab('Recipes & Regions')
  click(/Gamer Zero-Lag/)
  type('Snapshot name', 'Game')
  click('Save snapshot')
  click(/Ghost Mode/)
  expect(screen.getByText('Stealth Fortress')).toBeInTheDocument()
  click('Load')
  expect(screen.getByText('Low-Latency Gamer')).toBeInTheDocument()
  type('Export mode', 'commented-en')
  click('Explain: EN')
  expect(screen.getByLabelText('Export mode')).toHaveValue('commented-ru')
})

it('rejects invalid pasted YAML and leaves the working profile in place', () => {
  render(<App />)
  tab('Recipes & Regions')
  type('Paste YAML', 'rules: [')
  click('Import pasted YAML')
  expect(screen.getByText('invalid_yaml')).toBeVisible()
  expect(screen.getByLabelText('Quick region')).toHaveValue('ru')
})

it('rejects invalid editor drafts and commits a valid last keystroke on close', async () => {
  const { EditorView } = await import('@codemirror/view')
  render(<App />)
  fireEvent.keyDown(window, { key: 'x' })
  const content = await screen.findByLabelText('Edit YAML')
  const view = EditorView.findFromDOM(content)!
  const initial = view.state.sliceDoc()
  const replace = (text: string) => act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  })
  replace('rules: [')
  expect(await screen.findByText(/Draft not applied/)).toBeInTheDocument()
  expect(screen.getByLabelText('Quick region')).toHaveValue('ru')
  replace(initial.replace('geosite-tiktok,Fallback', 'geosite-tiktok,REJECT'))
  click('Close · Esc')
  const block = screen.getByRole('region', { name: 'Block Shield' })
  expect(within(block).getByRole('article', { name: 'TikTok' })).toBeVisible()
})
