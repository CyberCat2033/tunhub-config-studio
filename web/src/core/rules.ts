// Commas inside logic conditions belong to their operands, not the action.
function fields(text: string): string[] {
  let start = 0
  let depth = 0
  const parts: string[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    if (text[i] === ')') depth--
    if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

export interface Condition {
  type: string
  value: string
  operands: Condition[]
  noResolve: boolean
}

export interface Rule extends Condition {
  raw: string
  target: string
  targetOffset: number
}

function condition(parts: string[], depth: number): Condition {
  const type = parts[0].trim().toUpperCase()
  const value = parts[1]?.trim() ?? ''
  const operands: Condition[] = []
  if (['AND', 'OR', 'NOT'].includes(type)) {
    if (depth >= 16) throw new Error('rule_depth_limit')
    for (const part of fields(value.slice(1, -1))) {
      const arg = part.trim()
      if (arg.startsWith('(') && arg.endsWith(')')) {
        operands.push(condition(fields(arg.slice(1, -1)), depth + 1))
      }
    }
  }
  return { type, value, operands, noResolve: parts.some(p => p.trim() === 'no-resolve') }
}

export function parseRule(raw: string): Rule {
  const parts = fields(raw)
  const index = parts[0].trim().toUpperCase() === 'MATCH' ? 1 : 2
  const [action = ''] = parts.splice(index, 1)
  const targetOffset = parts.slice(0, index).join(',').length + 1 + action.length - action.trimStart().length
  return { ...condition(parts, 0), raw, target: action.trim(), targetOffset }
}

export function isQuic(rule: Rule): boolean {
  return rule.type === 'AND' && rule.operands.length === 2 &&
    rule.operands.some(c => c.type === 'NETWORK' && c.value.toLowerCase() === 'udp') &&
    rule.operands.some(c => c.type === 'DST-PORT' && c.value === '443')
}

export function isGeoRu(rule: Rule): boolean {
  return (rule.type === 'RULE-SET' && rule.value === 'geoip-ru') ||
    (rule.type === 'GEOIP' && rule.value.toUpperCase() === 'RU')
}

export function isGeoIp(rule: Rule): boolean {
  return rule.type === 'GEOIP' || (rule.type === 'RULE-SET' && /^geoip-.+/i.test(rule.value))
}

export const quicReject = 'AND,((NETWORK,udp),(DST-PORT,443)),REJECT'
