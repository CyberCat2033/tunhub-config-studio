import type { Core } from './compilerClient'
import type { SimulatedNode } from './proxyGroups'

export interface CompanionMeta {
  connected: boolean
  session?: { active: boolean; targetCore?: Core; proxies?: SimulatedNode[]; yaml?: string }
}

export interface CoreCheckResult {
  status: 'valid' | 'invalid' | 'incomplete' | 'unavailable'
  code: string
  hash?: string
  version?: string
  revision?: string
  resourcesHash?: string
  path?: string
}

async function request<T>(path: string, payload?: object): Promise<T> {
  const token = new URLSearchParams(location.search).get('token')
  const headers = new Headers({ Accept: 'application/json' })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (payload) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api/' + path, {
    method: payload ? 'POST' : 'GET', headers, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(payload ? 60000 : 900), redirect: 'error', referrerPolicy: 'same-origin',
  })
  if (!response.ok) throw new Error('Companion request failed (' + response.status + ')')
  return response.status === 204 ? undefined as T : response.json()
}

export async function fetchCompanionMeta(): Promise<CompanionMeta> {
  try {
    const meta = await request<CompanionMeta>('meta')
    if (meta && typeof meta === 'object' && !Array.isArray(meta)) return { ...meta, connected: meta.connected !== false }
  } catch { /* Static servers can return HTML, a 404, or no response. */ }
  return { connected: false }
}

export const validateWithCore = (yaml: string, core: Core, fetchProviders = false) =>
  request<CoreCheckResult>('validate', { yaml, core, fetchProviders })
export const saveToTunHubTemplates = (name: string, yaml: string) =>
  request<void>('templates/save', { name, yaml })
export const applyTunHubSession = (yaml: string, summary: string) =>
  request<void>('session/apply', { yaml, summary })
export const pingCompanion = () =>
  request<void>('ping').catch(() => undefined)
