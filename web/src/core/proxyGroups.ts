import type { Core, PreviewInput, ProxyDescriptor } from './compilerClient'
import { strings, type Mapping } from './yamlEngine'

export const simulatedNodes = [
  { name: 'VLESS-Alex_NL', type: 'VLESS' },
  { name: 'TrustTunnel-Alex_FI', type: 'TrustTunnel' },
  { name: 'Naive-Alex_SE', type: 'Naive' },
  { name: 'AmneziaWG-Alex_DE', type: 'WireGuard' },
] as const satisfies readonly ProxyDescriptor[]

export type SimulatedNode = {
  id?: string
  name: string
  type: typeof simulatedNodes[number]['type'] | 'AmneziaWG'
  core?: Core | 'both'
}

export function supportsCore(node: SimulatedNode, core: Core) {
  if (node.core) return node.core === 'both' || node.core === core
  return node.type !== (core === 'concord' ? 'TrustTunnel' : 'Naive')
}

export interface PoolState {
  customNodes?: readonly SimulatedNode[]
  serviceMode?: Readonly<Record<string, boolean>>
  core?: Core
  emptyFastPool?: boolean
  emptyAwgPool?: boolean
  online?: Readonly<Record<string, boolean>>
}

export function compilerInput(template: string, state: PoolState): PreviewInput {
  const nodes = state.customNodes ?? simulatedNodes
  const proxies = nodes.map(({ name, type }) => ({
    name, type: type === 'AmneziaWG' ? 'WireGuard' : type,
  }))
  const core = state.core ?? 'mihomo'
  const hiddenProxies: string[] = []
  const coreExcludedProxies: string[] = []
  for (const [i, { name, type }] of proxies.entries()) {
    if (state.serviceMode?.[name] === true || (type === 'WireGuard' ? state.emptyAwgPool : state.emptyFastPool)) {
      hiddenProxies.push(name)
    } else if (!supportsCore(nodes[i], core)) coreExcludedProxies.push(name)
  }
  return { template, core, proxies, hiddenProxies, coreExcludedProxies }
}

export function availableNodes(state: PoolState) {
  const { proxies, hiddenProxies, coreExcludedProxies } = compilerInput('', state)
  const excluded = new Set([...(hiddenProxies ?? []), ...(coreExcludedProxies ?? [])])
  return proxies.filter(node => !excluded.has(node.name))
}

export interface Resolution {
  chain: string[]
  finalTarget: string
  online: boolean | null
  lastResortRetry: boolean
  emptyFallback?: string
  leaked: boolean
  conditionalReason?: string
}

// Match ProfileCompiler's limited preview grammar. Never run arbitrary YAML regexes.
export function compileFilter(pattern: unknown, limit = 256) {
  if (pattern == null || pattern === '') return
  if (typeof pattern !== 'string' || pattern.length > limit) throw new Error('unsupported_filter')
  const insensitive = pattern.startsWith('(?i)')
  const source = insensitive ? pattern.slice(4) : pattern
  if (!/^[\p{L}\p{N}_ |()^$-]+$/u.test(source)) throw new Error('unsupported_filter')
  return new RegExp(source, insensitive ? 'iu' : 'u')
}

function terminal(name: string, online: boolean | null, conditionalReason?: string): Resolution {
  return {
    chain: [name], finalTarget: name === 'COMPATIBLE' ? 'DIRECT' : name, online,
    leaked: name === 'COMPATIBLE', lastResortRetry: false, conditionalReason,
  }
}

export function resolveGroup(groups: Mapping[], target: string, state: PoolState): Resolution {
  const nodes = availableNodes(state)
  const byName = new Map(groups.map(g => [g.name, g]))
  const cache = new Map<string, Resolution>()
  const visiting = new Set<string>()

  function resolve(name: string): Resolution {
    const cached = cache.get(name)
    if (cached) return cached
    if (visiting.has(name) || visiting.size >= 512) return terminal(name, null, 'group_cycle')
    const group = byName.get(name)
    if (!group) {
      if (nodes.some(n => n.name === name)) return terminal(name, state.online?.[name] !== false)
      if (['DIRECT', 'REJECT', 'REJECT-DROP', 'COMPATIBLE', 'PASS'].includes(name)) return terminal(name, true)
      return terminal(name, null, 'unknown_target')
    }
    visiting.add(name)
    const result = select(name, group)
    visiting.delete(name)
    cache.set(name, result)
    return result
  }

  function select(name: string, group: Mapping): Resolution {
    if (strings(group.use).length || group['include-all-providers'] || group['include-all']) {
      return terminal(name, null, 'provider_snapshot_required')
    }
    let members = strings(group.proxies).filter(member =>
      !(state.customNodes ?? simulatedNodes).some(node => node.name === member) || nodes.some(node => node.name === member))
    try {
      const include = compileFilter(group.filter)
      const exclude = compileFilter(group['exclude-filter'])
      const types = String(group['exclude-type'] ?? '').toLowerCase().split('|')
      if (group['include-all-proxies']) {
        members.push(...nodes.filter(node => !include || include.test(node.name)).map(node => node.name))
      }
      members = members.filter(member => {
        const node = nodes.find(n => n.name === member)
        return !exclude?.test(member) && !(node && types.includes(node.type.toLowerCase()))
      })
    } catch {
      return terminal(name, null, 'unsupported_filter')
    }

    if (!members.length) {
      const emptyFallback = String(group['empty-fallback'] ?? 'COMPATIBLE')
      const result = resolve(emptyFallback)
      // A rejecting empty pool cannot serve a parent group's health check.
      const online = emptyFallback.startsWith('REJECT') ? false : result.online
      return { ...result, chain: [name, ...result.chain], emptyFallback, online, leaked: result.finalTarget === 'DIRECT' }
    }

    // Health affects selection only. Offline nodes remain resolved members.
    const first = resolve(members[0])
    let choice = first
    let retry = false
    if (group.type === 'fallback') {
      const live = members.map(resolve).find(member => member.online)
      if (live) choice = live
      else retry = first.online === false && !first.emptyFallback
    }
    const heuristic = group.type === 'load-balance' || group.type === 'url-test'
    return {
      ...choice, chain: [name, ...choice.chain], lastResortRetry: retry || choice.lastResortRetry,
      conditionalReason: choice.conditionalReason ?? (heuristic ? 'live_metrics_required' : undefined),
    }
  }

  return resolve(target)
}
