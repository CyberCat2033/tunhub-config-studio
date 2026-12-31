import { useEffect, useRef, useState } from 'react'
import { laneOf } from '@/core/lanes'
import { resolveGroup } from '@/core/proxyGroups'
import type { traceRoute } from '@/core/routeTracer'
import { mapping } from '@/core/yamlEngine'
import { useStudio } from './studio'

export type Trace = ReturnType<typeof traceRoute>
export function pathFor(trace: Trace) {
  if (trace.route.leaked) return 'leak'
  const lane = laneOf(trace.route.finalTarget)
  return lane === 'vpn' && trace.route.chain.includes('AmneziaWG') ? 'reserve' : lane
}

const prefix = 'M 102 110 H 300 '
const paths = {
  direct: prefix + 'C 382 110 384 36 460 36 H 780 Q820 36 835 52 H900',
  vpn: prefix + 'H 518 C 600 110 600 98 695 98 S 800 94 902 94',
  reserve: prefix + 'H 518 C 600 110 575 174 695 174 S 790 94 902 94',
  block: prefix + 'C 382 110 384 184 460 184 H 528',
  leak: prefix + 'H 620 Q 780 110 840 36 H 902',
}
const vertical = 'M80 44H256Q284 44 284 92 '
const narrowPaths = {
  direct: vertical + 'H60V140 Q60 178 22 178 V300 Q22 350 180 350',
  block: vertical + 'Q300 92 300 140',
  vpn: vertical + 'H180V175 Q180 195 117 195 V260 Q117 301 180 301 V350',
  reserve: vertical + 'H180V175 Q180 195 273 195 V260 Q273 301 180 301 V350',
  leak: vertical + 'H180V350',
}
const colors = { direct: 'sage', vpn: 'rose', reserve: 'rose', block: 'coral', leak: 'amber' }

function Packet({ trace, index }: { trace: Trace; index: number }) {
  const ref = useRef<SVGGElement>(null)
  const id = pathFor(trace)
  const { reduced } = useStudio()
  useEffect(() => {
    const node = ref.current!
    const path = node.ownerSVGElement!.querySelector<SVGPathElement>('#wire-' + id)!
    if (!path.getTotalLength || reduced) return
    const length = path.getTotalLength()
    const start = performance.now() + index * 190
    let frame = 0
    function tick(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / 1600))
      const p = path.getPointAtLength(length * t)
      node.setAttribute('transform', 'translate(' + p.x + ' ' + p.y + ')')
      node.style.opacity = String(Math.min(t * 9, (1 - t) * 9, 1))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame); node.style.opacity = '0' }
  }, [trace, id, index, reduced])
  const color = 'var(--' + colors[id] + ')'
  const host = trace.probe.host
  const label = host.length > 18 ? host.slice(0, 17) + '…' : host
  const width = Math.max(54, label.length * 6.5 + 14)
  return <g ref={ref} opacity="0" pointerEvents="none">
    <title>{trace.probe.normalized}</title>
    <circle r="12" fill={color} opacity=".26" /><circle r="5.5" fill={color} />
    <line y1="-7" y2="-26" stroke={color} strokeWidth="1.2" opacity=".7" />
    <rect x={-width / 2} y="-46" width={width} height="20" rx="10" stroke={color} fill="var(--s0)" />
    <text className="scode" y="-33" textAnchor="middle">{label}</text>
  </g>
}

interface BoxProps {
  x: number; y: number; width: number; title: string; caption: string
  tone?: string; action?: () => void; hint?: string
}
function Box({ x, y, width, title, caption, tone = '', action, hint }: BoxProps) {
  return <g transform={'translate(' + x + ' ' + y + ')'} textAnchor="middle"
    role={action ? 'button' : undefined} aria-label={action ? title + ' · ' + hint : undefined}
    tabIndex={action ? 0 : undefined} onClick={action} onKeyDown={e => {
      if (action && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); action() }
    }}>
    <rect x={-width / 2} y={hint ? -35 : -27} width={width} height={hint ? 70 : 54} rx="17"
      className={'sbox ' + tone + (action ? ' click' : '')} />
    <text className="stitle" y={hint ? -12 : -3}>{title}</text>
    <text className="ssub" y={hint ? 5 : 14}>{caption}</text>
    {hint && <text className="scode" y="21">{hint}</text>}
  </g>
}

export function Highway({ traces }: { traces: Trace[] }) {
  const { pool, core, yaml, shield, dot, cards, watch, chaos, change, t, region, setBurst } = useStudio()
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 800px)').matches)
  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 800px)')
    const update = () => setNarrow(query.matches)
    query?.addEventListener('change', update)
    return () => query?.removeEventListener('change', update)
  }, [])
  const state = { ...pool, core: core === 'both' ? 'mihomo' as const : core }
  const fast = resolveGroup(yaml.groups, 'Fast_Nodes', state)
  const reserve = resolveGroup(yaml.groups, 'AmneziaWG', state)
  const active = new Set(traces.map(pathFor))
  const count = (lane: string) => cards.filter(c => c.active && c.lane === lane).length
  const toggleReserve = () => {
    change('Reserve pool updated', { pool: { ...pool, emptyAwgPool: !pool.emptyAwgPool } })
    setBurst(['youtube.com'])
  }
  return <div className="svg-scroll">
    <svg className="svg-stage" key={String(narrow)} viewBox={narrow ? '0 0 360 392' : '0 0 980 222'} aria-label="Animated traffic routes">
      {Object.entries(narrow ? narrowPaths : paths).map(([id, d]) => {
        if (id === 'leak' && !active.has('leak')) return null
        const tone = id === 'reserve' ? 'vpn' : id
        return <path key={id} id={'wire-' + id} className={'wire ' + tone + (active.has(id as keyof typeof paths) ? ' hot' : '')} d={d} />
      })}
      <Box x={narrow ? 80 : 68} y={narrow ? 44 : 110} width={116} title="Your Device" caption={'TUN · ' + String(mapping(yaml.data.tun).stack ?? 'Auto')} />
      <Box x={narrow ? 284 : 255} y={narrow ? 44 : 110} width={148} title="DNS Split Prism" action={() => watch(0)}
        caption={(dot ? 'DoT' : 'DNS') + ' · ' + region.id.toUpperCase()} hint="Explore DNS" />
      <Box x={narrow ? 60 : 507} y={narrow ? 140 : 36} width={narrow ? 108 : 148} title="Direct · ISP" tone="direct" caption={count('direct') + t(' service groups', ' групп')} />
      <Box x={narrow ? 180 : 507} y={narrow ? 140 : 110} width={narrow ? 122 : 148} title={narrow ? 'Smart VPN' : 'Smart VPN Chain'} tone="vpn" caption={count('vpn') + t(' service groups', ' групп')} />
      <Box x={narrow ? 300 : 507} y={narrow ? 140 : 184} width={narrow ? 108 : 148} title="Block Shield" tone="block" caption={count('block') + t(' blocked', ' заблокировано')} />
      <Box x={narrow ? 117 : 698} y={narrow ? 242 : 92} width={narrow ? 146 : 164} title="Fast_Nodes" action={chaos}
        tone={fast.emptyFallback ? 'off' : 'vpn'} caption={fast.emptyFallback ? 'Empty · ' + fast.emptyFallback :
          fast.online === false ? 'Offline · retry' : fast.finalTarget.slice(0, 23)}
        hint={pool.emptyFastPool ? 'Restore pool' : 'Empty this pool'} />
      <Box x={narrow ? 273 : 698} y={narrow ? 242 : 172} width={narrow ? 146 : 164} title="AmneziaWG" tone={active.has('reserve') ? 'vpn' : ''}
        action={toggleReserve} caption={reserve.emptyFallback ? 'Empty' : reserve.online ? 'Reserve · Online' : 'Reserve · Offline'}
        hint={pool.emptyAwgPool ? 'Restore reserve' : 'Empty reserve'} />
      <Box x={narrow ? 180 : 902} y={narrow ? 350 : 72} width={136} title="Internet" tone={shield ? '' : 'warn'} caption="No-Leak Gate"
        hint={active.has('leak') ? 'ISP LEAK' : shield ? t('Shield on', 'Защита вкл.') : t('Check pools', 'Проверьте пулы')} />
      {traces.map((trace, i) => <Packet key={i} trace={trace} index={i} />)}
    </svg>
  </div>
}
