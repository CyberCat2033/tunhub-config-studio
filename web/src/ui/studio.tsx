import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchCompanionMeta, pingCompanion, type CompanionMeta, type CoreCheckResult } from '@/core/companionApi'
import { builtInPacks, validateExtensionPack, applyExtensionPack, type EnabledPack, type ExtensionPack } from '@/core/extensionPacks'
import { projectLanes } from '@/core/lanes'
import { lintYaml } from '@/core/linter'
import { presets } from '@/core/presets'
import type { PoolState } from '@/core/proxyGroups'
import { applyRegion, detectRegion, regionFor, type Region, type RegionId } from '@/core/regions'
import { parseProbeInput, traceRoute } from '@/core/routeTracer'
import { isQuic } from '@/core/rules'
import { mapping, parseYaml, readRules, strings } from '@/core/yamlEngine'
import type { Core } from '@/core/compilerClient'

export const sections = ['routing', 'protection', 'groups', 'extensions', 'lab', 'diagnostics', 'profiles', 'guides'] as const
export type SectionId = typeof sections[number]
export const laneNames = { direct: 'Direct', vpn: 'Smart VPN', block: 'Block' }
export const lanes = ['direct', 'vpn', 'block'] as const
export const cores = ['mihomo', 'concord'] as const
export type Language = 'en' | 'ru'
export type ModalState = 'shortcuts' | 'export' | { lab: number } | null

interface Project {
  source: string
  slots: { name: string; source: string }[]
  packs: ExtensionPack[]
  enabled: EnabledPack[]
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem('tunhub.' + key)
    return raw ? JSON.parse(raw) : fallback
  } catch { return fallback }
}

function persist(key: string, value: unknown) {
  window.localStorage.setItem('tunhub.' + key, JSON.stringify(value))
}

function hasCompanionToken() {
  const params = new URLSearchParams(location.search)
  return params.has('token') || params.has('tunhub-session')
}

function isSessionLaunch() {
  const params = new URLSearchParams(location.search)
  return params.get('session') === '1' || params.has('tunhub-session')
}

function initialProject(): Project {
  const base: Project = { source: presets.daily.yaml, slots: [], packs: [], enabled: [] }
  try {
    const slots = load<Project['slots']>('slots', [])
    if (Array.isArray(slots)) base.slots = slots.filter(s => typeof s?.name === 'string' && typeof s.source === 'string')
    base.packs = load<unknown[]>('packs', []).map(validateExtensionPack)
    if (!isSessionLaunch()) {
      const active = load<string[]>('enabled', [])
      for (const id of active) {
        const pack = [...builtInPacks, ...base.packs].find(p => p.id === id)
        if (!pack) continue
        const after = applyExtensionPack(base.source, pack)
        base.enabled.push({ pack, before: base.source, after })
        base.source = after
      }
    }
  } catch { /* Ignore corrupt local data. */ }
  return base
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not complete the change'
}

export function inspect(source: string) {
  const yaml = parseYaml(source)
  readRules(yaml)
  return yaml
}

function isSimModified(pool: PoolState, sessionProxies?: PoolState['customNodes']) {
  if (pool.emptyFastPool || pool.emptyAwgPool) return true
  if (pool.online && Object.values(pool.online).some(v => v === false)) return true
  if (pool.serviceMode && Object.values(pool.serviceMode).some(Boolean)) return true
  if (pool.customNodes && pool.customNodes !== sessionProxies) return true
  return false
}

function useSession() {
  const [history, setHistory] = useState(() => ({ current: initialProject(), past: [] as Project[], future: [] as Project[] }))
  const project = history.current
  const { source, slots, enabled, packs } = project
  const [baseline, setBaseline] = useState(() => project.source)
  // Simulation sandbox state is intentionally separate from config undo/redo history.
  const [pool, setPoolState] = useState<PoolState>({})
  const [notice, setNotice] = useState<{ text: string; undoable?: boolean }>()
  const notify = (text: string, undoable = false) => setNotice({ text, undoable })
  const [lang, setLang] = useState<Language>(() => load('language', 'en'))
  const [light, setLight] = useState(() => load('light', false))
  const [reduced, setReduced] = useState(() => load('reduced', window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false))
  const [section, setSection] = useState<SectionId>('routing')
  const [routingView, setRoutingView] = useState<'lanes' | 'rules'>('lanes')
  const [lab, setLab] = useState(0)
  const [modal, setModal] = useState<ModalState>(null)
  const [inspectorOpen, setInspectorOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1250)
  const [inspectorTab, setInspectorTab] = useState<'yaml' | 'diff'>('yaml')
  const [inspectorWidth, setInspectorWidth] = useState(() => load('inspectorWidth', 410))
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [line, setLine] = useState(1)
  const [lineRequest, setLineRequest] = useState(0)
  const [core, setCore] = useState<Core | 'both'>('both')
  const [meta, setMeta] = useState<CompanionMeta>({ connected: false })
  const [traceTarget, setTraceTarget] = useState('discord.com')
  const [batchTargets, setBatchTargets] = useState<string[]>([])
  const [thv1Results, setThv1Results] = useState<{ source: string; core: Core | 'both'; items: { core: Core; result: CoreCheckResult }[] } | null>(null)

  const t = (en: string, ru: string) => lang === 'en' ? en : ru
  const yaml = useMemo(() => inspect(source), [source])
  const rules = useMemo(() => readRules(yaml), [yaml])
  const cards = useMemo(() => projectLanes(yaml), [yaml])
  const region = useMemo(() => regionFor(detectRegion(yaml)), [yaml])
  const findings = useMemo(() => lintYaml(source, core === 'mihomo' ? 'mihomo' : 'concord'), [source, core])
  const dns = mapping(yaml.data.dns)
  const dot = strings(dns.nameserver).length > 0 && strings(dns.nameserver).every(s => s.startsWith('tls://'))
  const shield = yaml.groups.length > 0 && !findings.some(f => f.code === 'missing_empty_fallback_reject')
  const quic = rules.findIndex(r => isQuic(r) && r.target.startsWith('REJECT'))
  const local = cards.find(c => c.id === 'banks')
  const ads = cards.find(c => c.id === 'ads')?.lane === 'block'
  const archetype = !shield ? 'Caution: Leak Risk!' : region.id === 'cn' ? 'China GFW Split' :
    local?.lane !== 'direct' && ads ? 'Stealth Fortress' : quic < 0 ? 'Low-Latency Gamer' : 'Balanced Daily Driver'
  const modified = source !== baseline
  const simActive = isSimModified(pool, meta.session?.proxies)

  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    document.documentElement.dataset.reduced = String(reduced)
    try {
      persist('language', lang)
      persist('light', light)
      persist('reduced', reduced)
      persist('inspectorWidth', inspectorWidth)
    } catch { notify('Browser settings could not be saved') }
  }, [lang, light, reduced, inspectorWidth])

  useEffect(() => {
    try {
      persist('slots', slots)
      persist('packs', packs)
      if (!isSessionLaunch()) persist('enabled', enabled.map(p => p.pack.id))
    } catch { notify('Browser storage is full or unavailable') }
  }, [slots, packs, enabled])

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), 4600)
    return () => clearTimeout(timeout)
  }, [notice])

  function change(label: string, patch: Partial<Project> | (() => Partial<Project>), resetBaseline = false) {
    try {
      const update = typeof patch === 'function' ? patch() : patch
      if (update.source !== undefined) inspect(update.source)
      if (Object.entries(update).every(([k, v]) => project[k as keyof Project] === v)) return true
      setHistory({ current: { ...project, ...update }, past: [...history.past.slice(-29), project], future: [] })
      if (resetBaseline && update.source !== undefined) setBaseline(update.source)
      notify(label, true)
      return true
    } catch (error) {
      notify(message(error))
      return false
    }
  }

  function edit(label: string, transform: (s: string) => string) {
    return change(label, () => ({ source: transform(source) }))
  }

  function updatePool(label: string, patch: PoolState | ((prev: PoolState) => PoolState)) {
    setPoolState(prev => typeof patch === 'function' ? patch(prev) : patch)
    notify(label, false)
  }

  function resetSim() {
    setPoolState(meta.session?.proxies ? { customNodes: meta.session.proxies } : {})
    notify('Simulation sandbox reset')
  }

  function travel(redo = false) {
    const { past, future } = history
    const current = redo ? future[0] : past.at(-1)
    if (!current) return
    setHistory({
      current,
      past: redo ? [...past, project] : past.slice(0, -1),
      future: redo ? future.slice(1) : [project, ...future],
    })
    notify(redo ? 'Change restored' : 'Change undone', false)
  }

  async function connect() {
    const result = await fetchCompanionMeta()
    if (!result.connected) return notify('TunHub companion unavailable')
    const session = result.session
    if (session?.active) {
      try {
        if (session.yaml !== undefined) inspect(session.yaml)
        if (session.targetCore) setCore(session.targetCore)
        const nextSource = session.yaml ?? source
        setHistory(h => ({ ...h, current: { ...h.current, source: nextSource, enabled: [] } }))
        setBaseline(nextSource)
        setPoolState({ customNodes: session.proxies })
      } catch { return notify('Invalid TunHub session') }
    }
    setMeta(result)
  }

  useEffect(() => {
    if (hasCompanionToken()) void connect()
  }, [])

  useEffect(() => {
    if (!meta.connected || meta.session?.active) return
    const timer = window.setInterval(() => { void pingCompanion() }, 25000)
    return () => window.clearInterval(timer)
  }, [meta.connected, meta.session?.active])

  function chooseRegion(value: Region | RegionId) {
    const next = applyRegion(source, value)
    if (change('Region updated', { source: next, enabled: enabled.filter(p => !p.pack.region) })) {
      const targetRegion = typeof value === 'string' ? regionFor(value) : value
      setTraceTarget(targetRegion.probes[0] ?? 'discord.com')
    }
  }

  function selectLine(targetLine?: number) {
    if (!targetLine || targetLine < 1) return
    setLine(targetLine)
    setLineRequest(n => n + 1)
  }

  function inspectLine(targetLine?: number, tab: 'yaml' | 'diff' = 'yaml') {
    if (targetLine && targetLine >= 1) selectLine(targetLine)
    setInspectorTab(tab)
    setInspectorOpen(true)
  }

  function watch(index: number) {
    setLab(index)
    setModal(null)
    setSection('guides')
  }

  function runTrace(raw: string) {
    const item = raw.trim()
    if (!item) return false
    try { parseProbeInput(item) } catch { notify('Invalid domain or IP · ' + item); return false }
    setTraceTarget(item)
    const traced = traceRoute(yaml, item, { ...pool, core: core === 'both' ? 'mihomo' : core })
    if (traced.rule.line) selectLine(traced.rule.line)
    return true
  }

  function runBatch(list: string[]) {
    const items = list.map(s => s.trim()).filter(Boolean)
    if (!items.length || items.length > 64) { notify('Enter 1–64 targets'); return false }
    for (const item of items) {
      try { parseProbeInput(item) } catch { notify('Invalid domain or IP · ' + item); return false }
    }
    setBatchTargets(items)
    if (items.length === 1) runTrace(items[0])
    return true
  }

  function chaos() {
    updatePool(pool.emptyFastPool ? 'Simulation: Fast pool restored' : 'Simulation: Fast pool emptied', prev => ({
      ...prev, emptyFastPool: !prev.emptyFastPool,
    }))
  }

  return {
    ...project, baseline, modified, pool, simActive, updatePool, resetSim,
    yaml, rules, cards, region, findings, dot, shield, quic, ads, archetype,
    change, edit, travel, canUndo: !!history.past.length, canRedo: !!history.future.length, notice, notify,
    lang, setLang, t, light, setLight, reduced, setReduced,
    section, setSection, routingView, setRoutingView,
    lab, setLab, watch, modal, setModal,
    inspectorOpen, setInspectorOpen, inspectorTab, setInspectorTab, inspectorWidth, setInspectorWidth,
    railCollapsed, setRailCollapsed,
    line, lineRequest, setLine, selectLine, inspectLine,
    core, setCore, meta, connect,
    traceTarget, setTraceTarget, batchTargets, setBatchTargets, runTrace, runBatch,
    thv1Results, setThv1Results,
    chooseRegion, chaos,
  }
}

const Studio = createContext<ReturnType<typeof useSession> | null>(null)
export function StudioProvider({ children }: { children: ReactNode }) {
  return <Studio.Provider value={useSession()}>{children}</Studio.Provider>
}
export function useStudio() {
  const studio = useContext(Studio)
  if (!studio) throw new Error('StudioProvider required')
  return studio
}
