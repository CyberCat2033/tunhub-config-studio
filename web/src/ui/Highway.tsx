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

const paths = {
  direct: 'M 118 96 H 286 C 350 96 355 34 420 34 H 780 Q 815 34 832 62',
  vpn: 'M 118 96 H 495 C 550 96 555 76 616 76 H 768 Q 805 76 832 76',
  reserve: 'M 118 96 H 495 C 550 96 555 148 616 148 H 768 Q 805 148 832 90',
  block: 'M 118 96 H 286 C 350 96 355 158 420 158 H 450',
  leak: 'M 118 96 H 495 C 545 96 555 113 590 113 H 752 C 788 113 796 88 832 88',
}

const strokeColors = { direct: 'var(--sage)', vpn: 'var(--rose)', reserve: 'var(--rose)', block: 'var(--coral)', leak: 'var(--amber)' }

export function Highway({ trace }: { trace: Trace }) {
  const { pool, core, yaml, shield, dot, cards, region, reduced, t } = useStudio()
  const simState = { ...pool, core: core === 'concord' ? 'concord' as const : 'mihomo' as const }
  const fast = resolveGroup(yaml.groups, 'Fast_Nodes', simState)
  const reserve = resolveGroup(yaml.groups, 'AmneziaWG', simState)
  const active = pathFor(trace)
  const count = (lane: string) => cards.filter(c => c.active && c.id !== 'global' && c.lane === lane).length
  const groupsLabel = (n: number) => `${n} ${t(n === 1 ? 'group' : 'groups', n === 1 ? 'группа' : n < 5 ? 'группы' : 'групп')}`
  const fastCaption = fast.emptyFallback ? 'Empty · ' + fast.emptyFallback
    : fast.online === false ? 'Offline · retry' : fast.finalTarget.slice(0, 20)
  const reserveCaption = reserve.emptyFallback ? 'Empty · ' + reserve.emptyFallback
    : reserve.online ? 'Reserve · Online' : 'Reserve · Offline'

  return <div className="svg-scroll">
    <svg className="hw-svg" viewBox="0 0 940 192" aria-label="Traffic flow map">
      <path className={'hw-wire direct' + (active === 'direct' ? ' hot' : '')} d={paths.direct} />
      <path className={'hw-wire vpn' + (active === 'vpn' ? ' hot' : '')} d={paths.vpn} />
      <path className={'hw-wire vpn' + (active === 'reserve' ? ' hot' : '')} d={paths.reserve} />
      <path className={'hw-wire block' + (active === 'block' ? ' hot' : '')} d={paths.block} />
      {active === 'leak' && <path className="hw-wire leak hot" d={paths.leak} />}
      {!reduced && <path className="hw-flow" stroke={strokeColors[active]} d={paths[active]} />}

      <g transform="translate(68,96)" textAnchor="middle">
        <rect className="hw-node" x="-52" y="-24" width="104" height="48" rx="11" />
        <text className="hw-t" y="-2">Device</text>
        <text className="hw-s" y="13">TUN · {String(mapping(yaml.data.tun).stack ?? 'mixed')}</text>
      </g>
      <g transform="translate(226,96)" textAnchor="middle">
        <rect className="hw-node" x="-64" y="-25" width="128" height="50" rx="11" />
        <text className="hw-t" y="-3">Split DNS</text>
        <text className="hw-s" y="13">{dot ? 'DoT' : 'DoH'} · {region.id.toUpperCase()}</text>
      </g>
      <g transform="translate(446,34)" textAnchor="middle">
        <rect className="hw-node direct" x="-64" y="-22" width="128" height="44" rx="10" />
        <text className="hw-t" y="-2">Direct · ISP</text>
        <text className="hw-s" y="12">{groupsLabel(count('direct'))}</text>
      </g>
      <g transform="translate(446,96)" textAnchor="middle">
        <rect className="hw-node vpn" x="-64" y="-22" width="128" height="44" rx="10" />
        <text className="hw-t" y="-2">Smart VPN</text>
        <text className="hw-s" y="12">{groupsLabel(count('vpn'))}</text>
      </g>
      <g transform="translate(446,158)" textAnchor="middle">
        <rect className="hw-node block" x="-64" y="-22" width="128" height="44" rx="10" />
        <text className="hw-t" y="-2">Block</text>
        <text className="hw-s" y="12">{count('block')}{t(' blocked', ' блок.')}</text>
      </g>
      <g transform="translate(668,76)" textAnchor="middle">
        <rect className={'hw-node ' + (fast.emptyFallback ? 'off' : 'vpn')} x="-74" y="-24" width="148" height="48" rx="11" />
        <text className="hw-t" y="-3">Fast_Nodes</text>
        <text className="hw-s" y="13">{fastCaption}</text>
      </g>
      <g transform="translate(668,148)" textAnchor="middle">
        <rect className={'hw-node ' + (active === 'reserve' ? 'vpn' : reserve.emptyFallback ? 'off' : '')} x="-74" y="-22" width="148" height="44" rx="11" />
        <text className="hw-t" y="-2">AmneziaWG</text>
        <text className="hw-s" y="12">{reserveCaption}</text>
      </g>
      <g transform="translate(868,76)" textAnchor="middle">
        <rect className={'hw-node ' + (active === 'leak' || !shield ? 'warn' : '')} x="-56" y="-25" width="112" height="50" rx="11" />
        <text className="hw-t" y="-3">Internet</text>
        <text className="hw-s" y="13">{active === 'leak' ? 'ISP LEAK' : shield ? 'No-leak ON' : 'Leak risk'}</text>
      </g>
    </svg>
  </div>
}
