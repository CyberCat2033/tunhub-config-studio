import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Check, Download, FolderOpen, HelpCircle, Layers, Moon, Package, PanelLeft, PanelRight,
  Play, Puzzle, Radar, Redo2, Route, Search, Settings, Shield, Sun, Undo2, X,
} from 'lucide-react'
import { applyTunHubSession } from '@/core/companionApi'
import { addCustomRule, laneOf } from '@/core/lanes'
import { regions, type RegionId } from '@/core/regions'
import { traceRoute } from '@/core/routeTracer'
import { Modal, Select, Snackbar } from './controls'
import { Mark } from './Mark'
import { laneNames, lanes, message, sections, StudioProvider, useStudio, type SectionId } from './studio'
import { Lanes } from './Lanes'
import { Protection } from './Protection'
import { Extensions } from './Extensions'
import { Recipes, Transfers } from './Recipes'
import { Labs, QuickLabModal } from './Labs'
import { Traffic } from './Traffic'
import { Diagnostics } from './Diagnostics'

const Groups = lazy(() => import('./Groups').then(m => ({ default: m.Groups })))
const XRay = lazy(() => import('./XRay'))

const sectionMeta: Record<SectionId, [string, string]> = {
  routing: ['Routing', 'Visual traffic lanes and ordered YAML rules'],
  protection: ['Protection & DNS', 'Leak prevention, protocol policy, DNS and TUN'],
  groups: ['Proxy Groups', 'Group strategies and failover simulation sandbox'],
  extensions: ['Extensions', 'Local extension-pack-v1 routing modules'],
  lab: ['Route Lab', 'Single & batch route trace, flow map and failover simulation'],
  diagnostics: ['Diagnostics', 'Studio linter, ProfileCompiler and native THV1 checks'],
  profiles: ['Profiles & Import', 'Regions, starter recipes, snapshots and file transfers'],
  guides: ['Animated Guides', 'On-demand conceptual explainers — leaves your config untouched'],
}

function Omnibar() {
  const s = useStudio()
  const [query, setQuery] = useState(s.traceTarget)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setQuery(s.traceTarget) }, [s.traceTarget])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  const traced = useMemo(() => {
    try {
      const m = traceRoute(s.yaml, s.traceTarget, { ...s.pool, core: s.core === 'concord' ? 'concord' : 'mihomo' })
      const c = s.core === 'both' ? traceRoute(s.yaml, s.traceTarget, { ...s.pool, core: 'concord' }) : undefined
      return { primary: m, concord: c }
    } catch { return null }
  }, [s.yaml, s.traceTarget, s.pool, s.core])

  const lane = traced ? (traced.primary.route.leaked ? 'leak' : laneOf(traced.primary.route.finalTarget)) : 'vpn'
  const tone = lane === 'leak' ? 'amber' : lane === 'direct' ? 'sage' : lane === 'block' ? 'coral' : 'rose'

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (s.runTrace(query || s.traceTarget)) setOpen(true)
  }

  return <div className="omnibar-wrap" ref={wrapRef}>
    <form className="omnibar-form" onSubmit={submit}>
      <Search className="omnibar-ic" aria-hidden="true" />
      <input id="probe" className="omnibar" aria-label="Domain, IP or port"
        placeholder="Trace domain or IP… (discord.com)" value={query}
        onChange={e => setQuery(e.target.value)} />
      <button type="submit" className="btn-tonal omnibar-btn">Trace</button>
    </form>
    {open && traced && <div className="trace-popover" role="region" aria-label="Quick trace result">
      <div className="row">
        <span className={'dot ' + tone} />
        <strong className="mono">{traced.primary.probe.normalized} → {traced.primary.route.finalTarget}</strong>
        {traced.concord && traced.concord.route.finalTarget !== traced.primary.route.finalTarget &&
          <span className="pill amber">Concord: {traced.concord.route.finalTarget}</span>}
        <button type="button" className="btn-icon end" aria-label="Close trace popover" onClick={() => setOpen(false)}><X /></button>
      </div>
      <div className="trace-pop-meta">
        {traced.primary.rule.line
          ? <>Matched rule #{traced.primary.rule.index + 1} · <code className="mono">Line {traced.primary.rule.line}</code></>
          : 'No winning rule'} · {s.t('Offline estimate', 'Офлайн-оценка')}
      </div>
      {traced.primary.rule.raw && <code className="trace-pop-rule mono">{traced.primary.rule.raw}</code>}
      {traced.primary.route.leaked && <p className="danger">{s.t(
        'An empty pool sent traffic directly to your ISP.',
        'Пустой пул направил трафик напрямую через провайдера.',
      )}</p>}
      <div className="row">
        {lanes.map(targetLane => <button key={targetLane} type="button" className={'btn-subtle hop-' + targetLane}
          aria-label={'Override ' + traced.primary.probe.host + ' → ' + laneNames[targetLane]}
          onClick={() => { s.edit('Updated route for ' + traced.primary.probe.host, src => addCustomRule(src, traced.primary.probe.host, targetLane)) }}>
          → {laneNames[targetLane]}
        </button>)}
        <button type="button" className="btn-tonal end" disabled={!traced.primary.rule.line}
          onClick={() => { s.inspectLine(traced.primary.rule.line, 'yaml'); setOpen(false) }}>View rule</button>
        <button type="button" className="btn-subtle" onClick={() => { s.setSection('lab'); setOpen(false) }}>Show map</button>
      </div>
    </div>}
  </div>
}

function SettingsMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStudio()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) &&
        !(e.target instanceof Element && e.target.closest('[data-settings-trigger]'))) onClose()
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open, onClose])
  if (!open) return null
  return <div ref={ref} className="popover" role="menu" aria-label="Preferences">
    <div className="popover-head">Preferences</div>
    <button type="button" role="menuitem" className="nav-item" onClick={() => s.setLang(s.lang === 'en' ? 'ru' : 'en')}>
      <span>Explain: {s.lang.toUpperCase()}</span>
      <span className="pill end">{s.lang === 'en' ? 'EN → RU' : 'RU → EN'}</span>
    </button>
    <button type="button" role="menuitem" className="nav-item" onClick={() => s.setLight(!s.light)}>
      {s.light ? <Moon /> : <Sun />}<span>{s.light ? 'Dark theme' : 'Light theme'}</span>
    </button>
    <button type="button" role="menuitem" className="nav-item" onClick={() => s.setReduced(!s.reduced)}>
      <span>Motion: {s.reduced ? 'Reduced' : 'Full'}</span>
    </button>
    <button type="button" role="menuitem" className="nav-item" onClick={() => { s.setModal('shortcuts'); onClose() }}>
      <HelpCircle /><span>Keyboard Shortcuts</span><kbd className="end">?</kbd>
    </button>
    {!s.meta.session?.active && <button type="button" role="menuitem" className="nav-item"
      onClick={() => window.location.assign('./plugins.html')}>
      <Package /><span>TunHub Plugins</span>
    </button>}
  </div>
}

function Workspace() {
  const s = useStudio()
  const [applyState, setApplyState] = useState<'idle' | 'pending' | 'applied'>('idle')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [dragging, setDragging] = useState(false)

  const warnCount = s.findings.filter(f => f.severity === 'error' || f.code === 'missing_empty_fallback_reject').length
  const issueCount = s.findings.length

  useEffect(() => {
    if (applyState === 'applied') return
    function keydown(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if (key === 'escape') {
        if (s.modal) { event.preventDefault(); s.setModal(null); return }
        if (settingsOpen) { event.preventDefault(); setSettingsOpen(false); return }
      }
      if (event.defaultPrevented || event.altKey || event.isComposing ||
        (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true],.cm-editor'))) return
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'z') return
        s.travel(event.shiftKey)
      } else if (key === '?') s.setModal(s.modal === 'shortcuts' ? null : 'shortcuts')
      else if (key === 'x') s.setInspectorOpen(v => !v)
      else if (s.modal) return
      else if (key === '/') document.getElementById('probe')?.focus()
      else if (/^[1-7]$/.test(key)) s.setSection(sections[+key - 1])
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  function startResize(e: React.PointerEvent) {
    e.preventDefault()
    setDragging(true)
    const startX = e.clientX
    const startW = s.inspectorWidth
    const onMove = (ev: PointerEvent) => {
      s.setInspectorWidth(Math.max(300, Math.min(620, startW + (startX - ev.clientX))))
    }
    const onUp = () => {
      setDragging(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  async function applySession() {
    setApplyState('pending')
    try { await applyTunHubSession(s.source, s.archetype); setApplyState('applied') }
    catch (error) { setApplyState('idle'); s.notify(message(error)) }
  }

  if (applyState === 'applied') return <main className="applied-screen">
    <div role="status" className="panel row">
      <Check className="safe" />
      <strong>{s.t(
        'Applied to TunHub — you can close this tab.',
        'Изменения переданы в TunHub — вкладку можно закрыть.',
      )}</strong>
    </div>
  </main>

  const navGroups: { head: string; items: { id: SectionId; label: string; icon: typeof Route; badge: string; warn?: boolean }[] }[] = [
    {
      head: 'Configure',
      items: [
        { id: 'routing' as const, label: 'Routing', icon: Route, badge: String(s.rules.length) },
        { id: 'protection' as const, label: 'Protection & DNS', icon: Shield, badge: s.shield ? '' : '!', warn: !s.shield },
        { id: 'groups' as const, label: 'Proxy Groups', icon: Layers, badge: String(s.yaml.groups.length) },
        { id: 'extensions' as const, label: 'Extensions', icon: Puzzle, badge: s.enabled.length ? String(s.enabled.length) : '' },
      ],
    },
    {
      head: 'Verify',
      items: [
        { id: 'lab' as const, label: 'Route Lab', icon: Radar, badge: s.simActive ? 'SIM' : '', warn: s.simActive },
        { id: 'diagnostics' as const, label: 'Diagnostics', icon: Activity, badge: issueCount ? String(issueCount) : 'OK', warn: warnCount > 0 },
      ],
    },
    {
      head: 'Files',
      items: [
        { id: 'profiles' as const, label: 'Profiles & Import', icon: FolderOpen, badge: '' },
      ],
    },
  ]

  const [title, subtitle] = sectionMeta[s.section]
  const cycleCore = () => {
    const order = ['both', 'mihomo', 'concord'] as const
    const next = order[(order.indexOf(s.core) + 1) % order.length]
    s.setCore(next)
    s.notify('Target core: ' + next)
  }

  return <div className="studio-app">
    {s.meta.session?.active && <div className="session-ribbon" role="status">
      <span className="dot sky" />
      <strong>Connected to TunHub{s.core !== 'both' ? ' · ' + (s.core === 'concord' ? 'Concord' : 'Mihomo') : ''}</strong>
      <span className="session-note">Real proxy names loaded (no secrets) · {s.modified ? 'Pending changes ready' : 'In sync'}</span>
      <button type="button" className="btn-subtle end" onClick={() => s.setModal('export')}>Export copy</button>
    </div>}

    <header className="topbar">
      <button type="button" className="btn-icon" aria-label="Toggle sidebar" aria-pressed={s.railCollapsed}
        onClick={() => s.setRailCollapsed(v => !v)}><PanelLeft /></button>
      <div className="brand">
        <div className="brand-mark"><Mark /></div>
        <h1>TunHub Studio</h1>
      </div>
      <span className="doc-status" title={s.archetype}>
        <code className="mono">base.yml</code>
        <span className={'dot ' + (!s.shield ? 'amber' : s.modified ? 'amber' : 'sage')} />
        <span>{!s.shield ? 'Leak Risk' : s.modified ? 'Modified' : 'Saved'}</span>
      </span>
      <Select aria-label="Quick region" className="region-select" value={s.region.id}
        options={[
          ...Object.keys(regions).map(id => ({ value: id, label: id === 'global' ? 'Global' : id.toUpperCase() })),
          ...(!Object.hasOwn(regions, s.region.id) ? [{ value: s.region.id, label: s.region.id.toUpperCase() }] : []),
          { value: 'iso', label: 'Custom ISO…' },
        ]}
        onChange={val => {
          if (val === 'iso') { s.setSection('profiles'); return }
          s.chooseRegion(val as RegionId)
        }} />

      <Omnibar />

      <div className="row-nowrap top-actions">
        <button type="button" className="btn-icon" aria-label="Undo" title="Undo (Ctrl+Z)"
          disabled={!s.canUndo} onClick={() => s.travel(false)}><Undo2 /></button>
        <button type="button" className="btn-icon" aria-label="Redo" title="Redo (Ctrl+Shift+Z)"
          disabled={!s.canRedo} onClick={() => s.travel(true)}><Redo2 /></button>
        <button type="button" className={'btn-subtle health-btn' + (warnCount ? ' warn' : '')}
          onClick={() => s.setSection('diagnostics')}>
          <span className={'dot ' + (warnCount ? 'amber' : 'sage')} />
          <span>{issueCount ? issueCount + (issueCount === 1 ? ' check' : ' checks') : 'Checks OK'}</span>
        </button>
        <button type="button" className={'btn-subtle' + (s.inspectorOpen ? ' is-active' : '')}
          aria-pressed={s.inspectorOpen} aria-keyshortcuts="X"
          onClick={() => s.setInspectorOpen(v => !v)}><PanelRight /><span>YAML</span></button>
        {s.meta.session?.active
          ? <button type="button" className="btn-primary" disabled={applyState === 'pending'} onClick={applySession}>
              <Check /><span>Apply &amp; Return to TunHub</span>
            </button>
          : <button type="button" className="btn-primary" onClick={() => s.setModal('export')}>
              <Download /><span>Export</span>
            </button>}
        <div className="settings-wrap">
          <button type="button" className={'btn-icon' + (settingsOpen ? ' is-active' : '')}
            data-settings-trigger="true" aria-label="Preferences" aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(v => !v)}><Settings /></button>
          <SettingsMenu open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </div>
      </div>
    </header>

    <div className="studio-body">
      <nav className={'rail' + (s.railCollapsed ? ' collapsed' : '')} aria-label="Studio sections">
        {navGroups.map(group => <div key={group.head} className="rail-group">
          <div className="rail-head">{group.head}</div>
          {group.items.map(item => {
            const Icon = item.icon
            const active = s.section === item.id
            return <button key={item.id} type="button" className={'nav-item' + (active ? ' is-active' : '')}
              aria-current={active ? 'page' : undefined} title={item.label}
              onClick={() => s.setSection(item.id)}>
              <Icon /><span className="nav-label">{item.label}</span>
              {item.badge && <span className={'nav-badge' + (item.warn ? ' warn' : '')}>{item.badge}</span>}
            </button>
          })}
        </div>)}
        <div className="rail-foot">
          <button type="button" className={'nav-item' + (s.section === 'guides' ? ' is-active' : '')}
            aria-current={s.section === 'guides' ? 'page' : undefined} title="Animated Guides"
            onClick={() => s.setSection('guides')}>
            <Play /><span className="nav-label">Animated Guides</span>
          </button>
          <div className="rail-core-full">
            <label htmlFor="core-select" className="rail-core-label">Target core</label>
            <div className="seg-core" role="group" aria-label="Target core">
              {(['both', 'mihomo', 'concord'] as const).map(c =>
                <button key={c} type="button" className={s.core === c ? 'is-active' : ''}
                  aria-pressed={s.core === c} onClick={() => s.setCore(c)}>
                  {c === 'both' ? 'Both' : c === 'mihomo' ? 'Mihomo' : 'Concord'}
                </button>)}
            </div>
            <select id="core-select" aria-label="Core" className="sr-only" value={s.core}
              onChange={e => s.setCore(e.target.value as typeof s.core)}>
              <option value="both">Both</option><option value="mihomo">Mihomo</option><option value="concord">Concord</option>
            </select>
          </div>
          <button type="button" className="nav-item rail-core-mini mono" title={'Target core: ' + s.core}
            onClick={cycleCore}>{s.core === 'both' ? 'M+C' : s.core.slice(0, 3).toUpperCase()}</button>
        </div>
      </nav>

      <main className="ws-main" id="workspace">
        <div className="ws-subbar">
          <div className="row">
            <h2 className="ws-title">{title}</h2>
            <span className="ws-sub">{subtitle}</span>
          </div>
          {s.section === 'routing' && <div className="seg end" role="tablist" aria-label="Routing view">
            <button type="button" role="tab" aria-selected={s.routingView === 'lanes'}
              className={s.routingView === 'lanes' ? 'is-active' : ''}
              onClick={() => s.setRoutingView('lanes')}>Lanes</button>
            <button type="button" role="tab" aria-selected={s.routingView === 'rules'}
              className={s.routingView === 'rules' ? 'is-active' : ''}
              onClick={() => s.setRoutingView('rules')}>Ordered Rules ({s.rules.length})</button>
          </div>}
          {s.section !== 'routing' && s.simActive && <span className="pill sky end">Simulation active</span>}
        </div>
        <div className="ws-scroll">
          <Suspense fallback={<p className="muted">Loading tools…</p>}>
            {s.section === 'routing' && <Lanes />}
            {s.section === 'protection' && <Protection />}
            {s.section === 'groups' && <Groups />}
            {s.section === 'extensions' && <Extensions />}
            {s.section === 'lab' && <Traffic />}
            {s.section === 'diagnostics' && <Diagnostics />}
            {s.section === 'profiles' && <Recipes />}
            {s.section === 'guides' && <Labs />}
          </Suspense>
        </div>
      </main>

      {s.inspectorOpen && <>
        <div className={'resizer-v' + (dragging ? ' dragging' : '')} role="separator" aria-orientation="vertical"
          aria-label="Resize YAML inspector" onPointerDown={startResize} />
        <aside className="inspector" style={{ width: s.inspectorWidth }} aria-label="YAML Inspector">
          <Suspense fallback={<div className="insp-loading" role="status">Loading YAML editor…</div>}>
            <XRay />
          </Suspense>
        </aside>
      </>}
    </div>

    {s.modal === 'shortcuts' && <Modal title="Keyboard Shortcuts">
      <div className="kbd-grid">{Object.entries({
        '/': 'Focus quick domain tracer',
        X: 'Toggle YAML / Diff inspector',
        '1–7': 'Switch studio sections',
        'Ctrl + Z': 'Undo config change',
        'Ctrl + Shift + Z': 'Redo config change',
        Space: 'Pick up or drop a draggable card',
        '← ↑ ↓ →': 'Move a card or navigate',
        '?': 'Show or hide shortcuts',
        Esc: 'Close overlay or cancel drag',
      }).map(([k, desc]) => <div key={k}><kbd>{k}</kbd><span>{desc}</span></div>)}</div>
    </Modal>}

    {s.modal === 'export' && <Modal title="Import & Export base.yml">
      <Transfers compact />
    </Modal>}

    {s.modal && typeof s.modal === 'object' && <QuickLabModal index={s.modal.lab} />}

    <Snackbar />
  </div>
}

export function App() {
  return <StudioProvider><Workspace /></StudioProvider>
}

export default App
