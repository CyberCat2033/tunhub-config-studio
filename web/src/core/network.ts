export type Network = 'tcp' | 'udp'
export type IpVersion = 4 | 6

export function ipVersion(host: string): IpVersion | null {
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) {
    return host.split('.').every(p => +p <= 255 && String(+p) === p) ? 4 : null
  }
  if (host.includes(':') && /^[\da-f:.]+$/i.test(host)) {
    try {
      new URL('http://[' + host + ']')
      return 6
    } catch { return null }
  }
  return null
}

function ipNumber(host: string, version: IpVersion) {
  if (version === 4) return host.split('.').reduce((n, octet) => (n << 8n) + BigInt(octet), 0n)
  // URL canonicalizes IPv4 tails and compresses a single run of zeroes.
  const [left, right] = new URL('http://[' + host + ']').hostname.slice(1, -1).split('::')
  const head = left ? left.split(':') : []
  const tail = right ? right.split(':') : []
  const zeros = Array<string>(8 - head.length - tail.length).fill('0')
  return BigInt('0x' + [...head, ...zeros, ...tail].map(part => part.padStart(4, '0')).join(''))
}

// A family marker plus the significant network bits gives a canonical
// prefix for both membership checks and indexing earlier rules.
export function networkPrefix(cidr: string) {
  const [address, prefix, ...extra] = cidr.split('/')
  const version = ipVersion(address)
  if (extra.length || !version) return undefined
  const bits = version === 4 ? 32 : 128
  if (prefix !== undefined && (!/^\d+$/.test(prefix) || +prefix > bits)) return undefined
  const binary = ipNumber(address, version).toString(2).padStart(bits, '0')
  return version + ':' + binary.slice(0, Number(prefix ?? bits))
}

export function coversCidr(outer: string, inner: string): boolean {
  const prefix = networkPrefix(outer)
  return prefix !== undefined && networkPrefix(inner)?.startsWith(prefix) === true
}

export function inCidr(host: string, cidr: string): boolean {
  return !host.includes('/') && coversCidr(cidr, host)
}

export function matchesPort(port: number, pattern: string | number) {
  return String(pattern).split('/').some(part => {
    const range = /^(\d+)(?:-(\d+))?$/.exec(part.trim())
    return !!range && port >= +range[1] && port <= +(range[2] ?? range[1])
  })
}

export function domainMatches(host: string, pattern: string) {
  const value = pattern.trim().toLowerCase()
  if (value.startsWith('+.') || value.startsWith('.')) {
    const suffix = value.slice(value.indexOf('.') + 1)
    return host === suffix || host.endsWith('.' + suffix)
  }
  const labels = host.split('.')
  const parts = value.split('.')
  return labels.length === parts.length && parts.every((part, i) => part === '*' || part === labels[i])
}

export interface Probe {
  host: string
  isIp: boolean
  ipVersion: IpVersion | null
  port: number
  network: Network
  normalized: string
}

export function parseProbeInput(raw: string): Probe {
  let input = raw.trim()
  const network = input.toLowerCase().endsWith('/udp') ? 'udp' : 'tcp'
  input = input.replace(/\/(udp|tcp)$/i, '')
  const hasScheme = /^https?:\/\//i.test(input)
  if (ipVersion(input) === 6) input = '[' + input + ']'
  if (!input || /[\s,\\]/.test(input) || (!hasScheme && input.includes('/'))) throw new Error('invalid_probe')
  const url = new URL(hasScheme ? input : 'https://' + input)
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  const version = ipVersion(host)
  const port = Number(url.port || (url.protocol === 'http:' ? 80 : 443))
  if (!port || !host || url.username || url.password ||
      (!version && !host.split('.').every(label => /^[a-z0-9_][a-z0-9_-]*$/i.test(label)))) {
    throw new Error('invalid_probe')
  }
  const normalized = (version === 6 ? '[' + host + ']' : host) + ':' + port + '/' + network
  return { host, isIp: !!version, ipVersion: version, port, network, normalized }
}
