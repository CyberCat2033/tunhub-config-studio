import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchCompanionMeta, pingCompanion, type CompanionMeta } from '@/core/companionApi'
import { builtInPacks, validateExtensionPack, applyExtensionPack, type EnabledPack, type ExtensionPack } from '@/core/extensionPacks'
import { projectLanes } from '@/core/lanes'
import { lintYaml } from '@/core/linter'
import { presets } from '@/core/presets'
import type { PoolState } from '@/core/proxyGroups'
import { applyRegion, detectRegion, regionFor, type Region, type RegionId } from '@/core/regions'
import { isQuic } from '@/core/rules'
import { mapping, parseYaml, readRules, strings } from '@/core/yamlEngine'
import type { Core } from '@/core/compilerClient'

export const tabs = ['Traffic Lanes', 'How It Works · Animated', 'Protection & Speed', 'Recipes & Regions', 'Groups & Sandbox', 'Extensions']
export const laneNames = { direct: 'Direct', vpn: 'Smart VPN', block: 'Block' }
export const lanes = ['direct', 'vpn', 'block'] as const
export const cores = ['mihomo', 'concord'] as const
type Language = 'en' | 'ru'
interface Project {
  source: string
  slots: { name: string; source: string }[]
  packs: ExtensionPack[]
  enabled: EnabledPack[]
  pool: PoolState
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
  const base: Project = { source: presets.daily.yaml, slots: [], packs: [], enabled: [], pool: {} }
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

function useSession() {
  const [history, setHistory] = useState(() => ({ current: initialProject(), past: [] as Project[], future: [] as Project[] }))
  const project = history.current
  const { source, slots, enabled, packs, pool } = project
  const [notice, setNotice] = useState<{ text: string }>()
  const notify = (text: string) => setNotice({ text })
  const [lang, setLang] = useState<Language>(() => load('language', 'en'))
  const [light, setLight] = useState(() => load('light', false))
  const [reduced, setReduced] = useState(() => load('reduced', window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false))
  const [hidden, setHidden] = useState(() => load('hidden', false))
  const [quests, setQuests] = useState<number[]>([])
  const [tab, setTab] = useState(0)
  const [lab, setLab] = useState(0)
  const [sheet, setSheet] = useState<'xray' | 'help' | null>(null)
  const [line, setLine] = useState(1)
  const [core, setCore] = useState<Core | 'both'>('both')
  const [meta, setMeta] = useState<CompanionMeta>({ connected: false })
  const [burst, setBurst] = useState<string[]>([])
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

  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    document.documentElement.dataset.reduced = String(reduced)
    try {
      persist('language', lang)
      persist('light', light)
      persist('reduced', reduced)
      persist('hidden', hidden)
    } catch { notify('Browser settings could not be saved') }
  }, [lang, light, reduced, hidden])
  useEffect(() => {
    try {
      persist('slots', slots)
      persist('packs', packs)
      if (!isSessionLaunch()) persist('enabled', enabled.map(p => p.pack.id))
    } catch { notify('Browser storage is full or unavailable') }
  }, [slots, packs, enabled])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(undefined), 5200)
    return () => clearTimeout(timeout)
  }, [notice])

  function change(label: string, patch: Partial<Project> | (() => Partial<Project>)) {
    try {
      const update = typeof patch === 'function' ? patch() : patch
      if (update.source !== undefined) inspect(update.source)
      if (Object.entries(update).every(([k, v]) => project[k as keyof Project] === v)) return true
      setHistory({ current: { ...project, ...update }, past: [...history.past.slice(-29), project], future: [] })
      notify(label)
      return true
    } catch (error) {
      notify(message(error))
      return false
    }
  }

  function edit(label: string, transform: (s: string) => string) {
    return change(label, () => ({ source: transform(source) }))
  }

  function travel(redo = false) {
    const { past, future } = history
    const current = redo ? future[0] : past.at(-1)
    if (!current) return
    setHistory({ current, past: redo ? [...past, project] : past.slice(0, -1),
      future: redo ? future.slice(1) : [project, ...future] })
    notify(redo ? 'Change restored' : 'Change undone')
  }

  async function connect() {
    const result = await fetchCompanionMeta()
    if (!result.connected) return notify('TunHub companion unavailable')
    const session = result.session
    if (session?.active) {
      try {
        if (session.yaml !== undefined) inspect(session.yaml)
        if (session.targetCore) setCore(session.targetCore)
        setHistory(h => ({ ...h, current: { ...h.current, source: session.yaml ?? h.current.source,
          pool: { customNodes: session.proxies }, enabled: [] } }))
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
    change('Region updated', () => ({
      source: applyRegion(source, value), enabled: enabled.filter(p => !p.pack.region),
    }))
  }
  function tick(index: number) {
    setQuests(old => old.includes(index) ? old : [...old, index])
  }
  function navigate(index: number, scroll = true) {
    setTab(index)
    if (index === 1) tick(3)
    if (scroll) document.getElementById('workspace')?.scrollIntoView?.({ block: 'start' })
  }
  function watch(index: number) {
    setLab(index)
    navigate(1)
  }
  function xray(selected = line) {
    setLine(selected)
    tick(3)
    setSheet('xray')
  }
  function chaos() {
    if (!pool.emptyFastPool) tick(2)
    change(pool.emptyFastPool ? 'Fast pool restored' : 'Fast pool emptied', { pool: { ...pool, emptyFastPool: !pool.emptyFastPool } })
    setBurst(['youtube.com'])
  }
  return {
    ...project, yaml, rules, cards, region, findings, dot, shield, quic, ads, archetype,
    change, edit, travel, canUndo: !!history.past.length, canRedo: !!history.future.length, notice, notify,
    lang, setLang, t, light, setLight, reduced, setReduced, hidden, setHidden, quests, tick, tab, navigate,
    lab, watch, sheet, setSheet, line, setLine, xray, core, setCore, meta, connect, burst, setBurst, chooseRegion, chaos,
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
