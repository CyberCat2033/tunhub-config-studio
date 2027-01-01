import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { builtInPacks } from '@/core/extensionPacks'
import App from '../App'

// jsdom has no layout implementation for CodeMirror's text ranges.
Range.prototype.getClientRects = () => document.body.getClientRects()
Range.prototype.getBoundingClientRect = () => new DOMRect()

beforeEach(() => {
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
const nav = (name: string | RegExp) => {
  const rail = screen.getByRole('navigation', { name: 'Studio sections' })
  fireEvent.click(within(rail).getByRole('button', { name }))
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const pick = (label: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  const list = screen.getByRole('listbox', { name: label })
  fireEvent.mouseDown(within(list).getByRole('option', { name: option }))
}
const input = 'Domain, IP or port'

it('renders TunHub Studio without network requests and supports keyboard navigation', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  expect(screen.getByText('TunHub Studio')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Lanes' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.keyDown(window, { key: '/' })
  expect(screen.getByLabelText(input)).toHaveFocus()
  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByRole('dialog')).toHaveTextContent('Keyboard Shortcuts')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})

it('moves TikTok to Block, supports undo and redo, and updates Unmatched traffic', () => {
  render(<App />)
  const block = screen.getByRole('region', { name: 'Block' })
  const card = () => within(block).queryByRole('article', { name: 'TikTok' })
  pick('Destination for TikTok', 'Block')
  expect(card()).toBeInTheDocument()
  fireEvent.click(screen.getAllByRole('button', { name: 'Undo' })[0])
  expect(card()).toBeNull()
  fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
  expect(card()).toBeInTheDocument()
  pick('Unmatched traffic destination', 'Direct')
  expect(screen.getByRole('combobox', { name: 'Unmatched traffic destination' })).toHaveTextContent('Direct')
  click(/\+ Block Ads & Trackers/)
  expect(screen.getByRole('button', { name: 'Remove Ads & Trackers' })).toBeInTheDocument()
  click('Remove Ads & Trackers')
  expect(screen.queryByRole('button', { name: 'Remove Ads & Trackers' })).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: /Ordered Rules/ }))
  const beforeCount = screen.getAllByRole('button', { name: /Delete rule / }).length
  click('Delete rule 1')
  expect(screen.getAllByRole('button', { name: /Delete rule / })).toHaveLength(beforeCount - 1)
})

it('traces discord.com in the omnibar and overrides its route', () => {
  render(<App />)
  type(input, 'discord.com')
  click('Trace')
  const pop = screen.getByRole('region', { name: 'Quick trace result' })
  expect(within(pop).getByText(/discord\.com:443/)).toBeVisible()
  expect(within(pop).getByText(/Matched rule #/)).toBeVisible()
  fireEvent.click(within(pop).getByRole('button', { name: 'Override discord.com → Block' }))
  expect(within(pop).getByText('DOMAIN-SUFFIX,discord.com,REJECT')).toBeInTheDocument()
})

it('switches region to China and traces baidu.com through AliDNS in Route Lab', () => {
  render(<App />)
  pick('Quick region', 'CN')
  expect(screen.getByText('China Domestic Apps')).toBeInTheDocument()
  nav('Route Lab')
  type('Route Lab target', 'baidu.com')
  fireEvent.click(within(screen.getByRole('region', { name: 'Route tracer' })).getByRole('button', { name: 'Trace' }))
  expect(screen.getByText(/https:\/\/dns\.alidns\.com/)).toBeInTheDocument()
  expect(screen.getByText('DOMAIN-SUFFIX,baidu.com,DIRECT')).toBeInTheDocument()
  expect(screen.getByText(/Offline estimate · \.mrs/)).toBeInTheDocument()
})

it('opens dockable non-modal CodeMirror inspector on the trace line and shows a diff', async () => {
  render(<App />)
  type(input, 'discord.com')
  click('Trace')
  const pop = screen.getByRole('region', { name: 'Quick trace result' })
  fireEvent.click(within(pop).getByRole('button', { name: 'Override discord.com → Block' }))
  fireEvent.click(within(pop).getByRole('button', { name: 'View rule' }))
  const aside = await screen.findByRole('complementary', { name: 'YAML Inspector' })
  expect(await within(aside).findByLabelText('Edit YAML', {}, { timeout: 4000 })).toBeInTheDocument()
  fireEvent.click(within(aside).getByRole('tab', { name: 'Diff' }))
  expect(aside.querySelector('.add')).toHaveTextContent('discord.com')
  fireEvent.click(within(aside).getByRole('button', { name: 'Close YAML inspector' }))
  expect(screen.queryByRole('complementary', { name: 'YAML Inspector' })).not.toBeInTheDocument()
})

it.each(['__proto__', 'http://'])('rejects malicious JSON containing %s', invalid => {
  render(<App />)
  nav(/Extensions/)
  const json = JSON.stringify(builtInPacks[2]).replace('ai-dev', 'unsafe-pack')
  type('Extension pack JSON', invalid === '__proto__' ? json.replace('{', '{"__proto__":{},') : json.replace('https://', invalid))
  click('Import pack')
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid pack')
  expect(screen.getAllByRole('switch')).toHaveLength(3)
})

it('creates a validated custom pack, toggles it, and persists the selection', () => {
  const app = render(<App />)
  nav(/Extensions/)
  click('Create My Own Pack')
  type('Domains', 'tool.example')
  expect(screen.getByText('Valid extension-pack-v1')).toBeVisible()
  click('Save custom pack')
  fireEvent.click(screen.getByRole('switch', { name: 'My sites' }))
  app.unmount()
  render(<App />)
  nav(/Extensions/)
  expect(screen.getByRole('switch', { name: 'My sites' })).toBeChecked()
  fireEvent.click(screen.getByRole('switch', { name: 'My sites' }))
  click('Delete My sites')
  expect(screen.queryByRole('switch', { name: 'My sites' })).toBeNull()
  nav(/Routing/)
  expect(screen.queryByRole('article', { name: 'tool.example' })).toBeNull()
})

it('keeps simulation sandbox separate from config undo and resolves both cores in Diagnostics', async () => {
  render(<App />)
  nav(/Proxy Groups/)
  fireEvent.click(await screen.findByRole('button', { name: 'Empty Fast Pool' }))
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  click('+ Add server')
  expect(screen.getByLabelText('Server 5 name')).toBeInTheDocument()
  type('Group name', 'test')
  click('+ Add group')
  expect(screen.getByRole('button', { name: 'Remove group test' })).toBeInTheDocument()
  click('Remove group test')
  expect(screen.queryByRole('button', { name: 'Remove group test' })).toBeNull()
  click('Remove group Fast_Nodes')
  expect(screen.getByText(/Cannot delete "Fast_Nodes"/)).toBeVisible()
  nav(/Diagnostics/)
  await waitFor(() => expect(screen.getAllByText('Passed')).toHaveLength(3))
  expect(screen.getAllByText(/→ REJECT/)).toHaveLength(2)
})

it('plays all six guides, switches language in Preferences and shows leak risk when empty-pool shield is disabled', () => {
  render(<App />)
  nav('Animated Guides')
  click('Preferences')
  fireEvent.click(screen.getByRole('menuitem', { name: /Explain: EN/ }))
  expect(screen.getByText(/виртуальный адрес/)).toBeInTheDocument()
  const labs = document.querySelectorAll('.exp-tab')
  expect(labs.length).toBe(6)
  labs.forEach(button => {
    fireEvent.click(button)
    click('Try breaking it / compare')
    expect(screen.getByRole('button', { name: 'Restore example' })).toBeInTheDocument()
  })
  nav(/Protection & DNS/)
  fireEvent.click(screen.getByRole('switch', { name: 'Block traffic when proxy pools are empty' }))
  expect(screen.getAllByText('Leak Risk').length).toBeGreaterThan(0)
})

it('uses an active local session and requires explicit provider fetch opt-in', async () => {
  window.history.replaceState(null, '', '/?token=studio')
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: () => ({
    session: { active: true, proxies: [{ name: 'Local VLESS', type: 'VLESS' }] },
  }) }).mockResolvedValue({ ok: true, json: () => ({ status: 'valid', code: 'valid' }) })
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  expect(await screen.findByText(/Connected to TunHub/)).toBeVisible()
  nav(/Proxy Groups/)
  expect(screen.getByRole('button', { name: 'Local VLESS' })).toBeInTheDocument()
  nav(/Diagnostics/)
  expect(await screen.findByRole('checkbox')).not.toBeChecked()
  click('Verify with native core')
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(JSON.parse(fetch.mock.calls[1][1].body).fetchProviders).toBe(false)
  expect(await screen.findByText(/mihomo/)).toBeInTheDocument()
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
  nav(/Proxy Groups/)
  expect(screen.queryByRole('button', { name: 'Mock-1' })).toBeNull()
  click('Apply & Return to TunHub')
  expect(await screen.findByText(/Applied to TunHub — you can close this tab/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /Apply & Return/ })).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][0]).toBe('/api/session/apply')
})

it('runs a batch scenario in Route Lab and reroutes only one row', () => {
  render(<App />)
  nav('Route Lab')
  click('Great Firewall China')
  const table = within(screen.getByRole('table'))
  expect(table.getAllByRole('row')).toHaveLength(6)
  fireEvent.click(table.getByRole('button', { name: 'Override baidu.com → Block' }))
  expect(table.getAllByRole('row')[1]).toHaveTextContent('REJECT / REJECT')
})

it('switches recipes, saves a snapshot, restores it, and syncs export mode language', () => {
  render(<App />)
  nav('Profiles & Import')
  click(/Gamer Zero-Lag/)
  type('Snapshot name', 'Game')
  click('Save snapshot')
  click(/Ghost Mode/)
  click('Load')
  pick('Export mode', 'Commented EN')
  click('Preferences')
  fireEvent.click(screen.getByRole('menuitem', { name: /Explain: EN/ }))
  expect(screen.getByRole('combobox', { name: 'Export mode' })).toHaveTextContent('Commented RU')
})

it('rejects invalid pasted YAML and leaves the working profile in place', () => {
  render(<App />)
  nav('Profiles & Import')
  type('Paste YAML', 'rules: [')
  click('Import pasted YAML')
  expect(screen.getByText('invalid_yaml')).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Quick region' })).toHaveTextContent('RU')
})

it('rejects invalid YAML drafts in the dockable inspector and commits a valid edit on close', async () => {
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
  expect(await screen.findByText(/Draft contains errors/)).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Quick region' })).toHaveTextContent('RU')
  replace(initial.replace('geosite-tiktok,Fallback', 'geosite-tiktok,REJECT'))
  click('Close YAML inspector')
  const block = screen.getByRole('region', { name: 'Block' })
  expect(within(block).getByRole('article', { name: 'TikTok' })).toBeVisible()
})
