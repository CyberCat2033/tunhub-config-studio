import { lazy, Suspense, useEffect, useState } from 'react'
import { Braces, Moon, Package, Play, Sun } from 'lucide-react'
import { applyTunHubSession } from '@/core/companionApi'
import { regions, type RegionId } from '@/core/regions'
import { Dialog, Snackbar } from './controls'
import { Mark } from './Mark'
import { message, StudioProvider, tabs, useStudio } from './studio'
import { Traffic } from './Traffic'
import { Lanes } from './Lanes'
import { Labs } from './Labs'
import { Protection } from './Protection'
import { Recipes } from './Recipes'
import { Extensions } from './Extensions'

const Groups = lazy(() => import('./Groups').then(module => ({ default: module.Groups })))
const XRay = lazy(() => import('./XRay'))
const panels = [Lanes, Labs, Protection, Recipes, Groups, Extensions]

function Verdict() {
  const { t, shield, dot, ads, cards } = useStudio()
  const local = cards.find(c => c.id === 'banks')
  const direct = local?.active && local.lane === 'direct'
  const games = cards.find(c => c.id === 'games')
  const vpn = cards.find(c => c.id === 'global')?.lane === 'vpn'
  const meters = [
    ['Speed', direct ? 'Local' : 'Routed', direct ? 'sage' : 'rose', direct
      ? t('Local sites skip VPN', 'Сайты региона без VPN') : t('No local shortcut', 'Нет прямого пути')],
    ['Battery', dot ? 'Quiet' : 'Variable', dot ? 'sage' : 'amber', dot
      ? t('DoT for web lookups', 'DoT для сайтов') : t('Check DNS transport', 'Проверьте тип DNS')],
    ['Privacy', ads ? 'Filtered' : 'Basic', ads ? 'rose' : 'amber', ads
      ? t('Ads list blocked', 'Реклама блокируется') : t('Ads can pass', 'Реклама разрешена')],
    ['Leak Safety', shield ? 'Locked' : 'Review', shield ? 'sage' : 'coral', shield
      ? t('Empty pools reject', 'Пустые пулы закрыты') : t('Check empty pools', 'Проверьте пустые пулы')],
  ]
  return <section className="verdict-bar" aria-label="Live verdict">
    <div className="verdict-copy" aria-live="polite">
      <b>{direct ? t('Local sites go directly to your ISP. ', 'Сайты региона идут через провайдера. ') :
        t('Local sites follow your routing rules. ', 'Маршрут местных сайтов задают правила. ')}</b>
      {games?.active && games.lane === 'direct' && t('Game downloads skip the VPN. ', 'Загрузки игр идут без VPN. ')}
      {ads && t('Known ads are blocked. ', 'Известная реклама блокируется. ')}
      {vpn ? t('Unmatched traffic uses Smart VPN. ', 'Остальной трафик идёт через VPN. ') :
        t('Check the last route for unmatched traffic. ', 'Проверьте маршрут по умолчанию. ')}
      {shield ? t('Empty server pools block connections.', 'Пустые пулы блокируют соединения.') :
        t('An empty pool may expose your connection.', 'Пустой пул может пропустить трафик напрямую.')}
    </div>
    <div className="meters">{meters.map(([title, value, tone, why]) =>
      <div key={title} className="meter">
        <div className="meter-top">{title}<span style={{ color: 'var(--' + tone + ')' }}>{value}</span></div>
        <div className="meter-bar"><div className={'meter-fill ' + tone} /></div>
        <div className="meter-why">{why}</div>
      </div>)}</div>
  </section>
}

function Workspace() {
  const s = useStudio()
  const [applyState, setApplyState] = useState<'idle' | 'pending' | 'applied'>('idle')
  const { lang, light, reduced, tab, sheet, region, meta, navigate, xray, setSheet, setBurst } = s
  const Panel = panels[tab]
  const focusProbe = () => document.getElementById('probe')?.focus()
  function test() {
    setBurst([region.probes[0], 'discord.com', 'youtube.com:443/udp', 'tiktok.com'])
    document.getElementById('traffic')?.scrollIntoView?.({ block: 'nearest' })
  }
  useEffect(() => {
    if (applyState === 'applied') return
    function keydown(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if (key === 'escape' && sheet) {
        event.preventDefault()
        setSheet(null)
        return
      }
      if (event.defaultPrevented || event.altKey || event.isComposing ||
        (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]'))) return
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'z') return
        s.travel(event.shiftKey)
      } else if (key === '?') setSheet(sheet === 'help' ? null : 'help')
      else if (key === 'x') sheet === 'xray' ? setSheet(null) : xray()
      else if (sheet) return
      else if (key === '/') focusProbe()
      else if (key === 't') test()
      else if (/^[1-6]$/.test(key)) navigate(+key - 1)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  if (applyState === 'applied') return <main className="app">
    <div role="status" className="banner row"><strong>{s.t(
      'Applied to TunHub — you can close this tab.',
      'Изменения переданы в TunHub — вкладку можно закрыть.',
    )}</strong></div>
  </main>
  const quests = [
    ['Move an app', () => { navigate(0); document.getElementById('tiktok')?.focus() }],
    ['Check a domain', focusProbe], ['Try empty pool', s.chaos], ['Play a lab or open X-Ray', () => s.watch(0)],
  ] as const
  return <div className="app">
    <header className="topbar">
      <div className="brand"><div className="brand-ic"><Mark /></div>
        <h1>TunHub Config Studio<small>Traffic Studio</small></h1>
      </div>
      <span className={'arch-badge' + (s.shield ? '' : ' warn')}>{s.archetype}</span>
      <select aria-label="Quick region" className="region" value={region.id} onChange={event => {
        if (event.target.value === 'iso') { navigate(3); return }
        s.chooseRegion(event.target.value as RegionId)
      }}>
        {Object.keys(regions).map(id => <option key={id} value={id}>{id === 'global' ? 'Global' : id.toUpperCase()}</option>)}
        {!Object.hasOwn(regions, region.id) && <option value={region.id}>{region.id.toUpperCase()}</option>}
        <option value="iso">ISO…</option>
      </select>
      <div className="row end actions">
        <button onClick={() => s.setLang(lang === 'en' ? 'ru' : 'en')}>Explain: {lang.toUpperCase()}</button>
        <button onClick={() => s.setLight(!light)}>{light ? <Moon /> : <Sun />}{light ? 'Dark' : 'Light'}</button>
        <button onClick={() => s.setReduced(!reduced)}>Motion: {reduced ? 'Reduced' : 'Full'}</button>
        <button onClick={() => xray()} aria-keyshortcuts="X"><Braces /> X-Ray YAML <kbd>X</kbd></button>
        {!meta.session?.active && <button onClick={() => window.location.assign('./plugins.html')}><Package /> TunHub Plugins</button>}
        <button aria-label="Keyboard shortcuts (?)" onClick={() => setSheet('help')}>?</button>
        <button className="primary" onClick={test} aria-keyshortcuts="T"><Play fill="currentColor" /> Test My Setup <kbd>T</kbd></button>
      </div>
    </header>
    {meta.session?.active && <div className="banner row"><strong>Connected to TunHub · Real proxy names loaded (no secrets)</strong>
      <button className="primary end" disabled={applyState === 'pending'} onClick={async () => {
        setApplyState('pending')
        try { await applyTunHubSession(s.source, s.archetype); setApplyState('applied') }
        catch (error) { setApplyState('idle'); s.notify(message(error)) }
      }}>Apply &amp; Return to TunHub</button></div>}
    {!s.hidden && <div className="quest-strip"><span className="quest-label">Try it live</span>
      {quests.map(([label, run], i) => <button key={label} className={'quest-chip' + (s.quests.includes(i) ? ' done' : '')} onClick={run}>
        <span className="q-dot">{s.quests.includes(i) ? '✓' : i + 1}</span>{label}
      </button>)}
      <button className="end" onClick={() => s.setHidden(true)}>Hide</button>
    </div>}
    <Verdict />
    <Traffic />
    <main className="board" id="workspace">
      <div role="tablist" aria-label="Studio tools" className="connected-tabs" onKeyDown={e => {
        const next = ({ ArrowRight: (tab + 1) % 6, ArrowLeft: (tab + 5) % 6, Home: 0, End: 5 })[e.key]
        if (next === undefined) return
        e.preventDefault()
        navigate(next, false)
        document.getElementById('tab-' + next)?.focus()
      }}>
        {tabs.map((name, i) => <button key={name} id={'tab-' + i} role="tab" aria-selected={tab === i} aria-controls="panel"
          tabIndex={i === tab ? 0 : -1} className={tab === i ? 'active' : ''} onClick={() => navigate(i, false)}>{name}</button>)}
      </div>
      <section role="tabpanel" id="panel" aria-labelledby={'tab-' + tab}><Suspense fallback={<p>Loading tools…</p>}><Panel /></Suspense></section>
    </main>
    {sheet === 'help' && <Dialog title="Keyboard Shortcuts">
      <div className="kbd-grid">{Object.entries({
        '/': 'Focus domain tester', T: 'Test my setup', X: 'Toggle X-Ray YAML', '1–6': 'Switch tools',
        'Ctrl + Z': 'Undo', 'Ctrl + Shift + Z': 'Redo', Space: 'Pick up or drop a card', '← ↑ ↓ →': 'Move a card or select a tab',
        '?': 'Show shortcuts', Esc: 'Close or cancel drag',
      }).map(([key, text]) => <div key={key}><kbd>{key}</kbd><span>{text}</span></div>)}</div>
    </Dialog>}
    {sheet === 'xray' ? <Suspense fallback={<div role="status">Opening editor…</div>}><XRay /></Suspense> : <Snackbar />}
  </div>
}

export function App() {
  return <StudioProvider><Workspace /></StudioProvider>
}

export default App
