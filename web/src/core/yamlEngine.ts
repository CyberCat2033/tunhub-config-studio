import {
  isAlias, isMap, isNode, isScalar, isSeq, LineCounter, parseDocument, stringify, visit,
  type Node, type ParsedNode, type YAMLMap, type YAMLSeq,
} from 'yaml'
import { parseRule, type Rule } from './rules'

export type Mapping = Record<string, unknown>
export type YamlValue = string | number | boolean | null | readonly YamlValue[] | { [key: string]: YamlValue }
type Path = readonly (string | number)[]

export function mapping(value: unknown): Mapping {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Mapping : {}
}

export function strings(value: unknown): string[] {
  return typeof value === 'string' ? [value] : Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string') : []
}

function validate(root: ParsedNode | null) {
  if (!isMap(root)) throw new Error('yaml_mapping_required')
  let events = 4 // stream and document boundaries
  function check(node: ParsedNode, depth: number) {
    if (++events > 40000) throw new Error('template_node_limit')
    if (isAlias(node) || node.anchor) throw new Error('yaml_alias_not_supported')
    if (node.tag) throw new Error('yaml_explicit_tag_not_supported')
    if (isScalar(node)) {
      if (typeof node.value === 'number' && !Number.isFinite(node.value)) throw new Error('non_finite_yaml_value')
      return
    }
    if (depth >= 32) throw new Error('template_depth_limit')
    if (isMap(node)) {
      const keys = new Set<string>()
      for (const { key, value } of node.items) {
        if (!isScalar(key) || typeof key.value !== 'string' || key.value === '<<') throw new Error('invalid_yaml_key')
        if (keys.has(key.value)) throw new Error('duplicate_yaml_key')
        keys.add(key.value)
        check(key, depth + 1)
        if (value) check(value, depth + 1)
      }
    } else {
      for (const item of node.items) check(item, depth + 1)
    }
    if (++events > 40000) throw new Error('template_node_limit')
  }
  check(root, 0)
}

export function parseYaml(source: string) {
  if (source.length > 262144 || new TextEncoder().encode(source).length > 262144) {
    throw new Error('template_size_limit')
  }
  const lines = new LineCounter()
  // Check uniqueness with a Set above instead of a quadratic scan per map.
  const doc = parseDocument(source, { keepSourceTokens: true, lineCounter: lines, uniqueKeys: false, prettyErrors: false })
  if (doc.errors.length) {
    const error = doc.errors[0]
    throw new Error(error.code === 'MULTIPLE_DOCS' ? 'multiple_yaml_documents' : 'invalid_yaml',
      { cause: lines.linePos(error.pos[0]).line })
  }
  validate(doc.contents)
  const data: Mapping = doc.toJS({ maxAliasCount: 0 })
  const groups = Array.isArray(data['proxy-groups']) ? data['proxy-groups'].map(mapping) : []
  return { source, doc, data, groups, lines, eol: source.includes('\r\n') ? '\r\n' : '\n' }
}

export type ParsedYaml = ReturnType<typeof parseYaml>
type Input = string | ParsedYaml
const parsed = (input: Input) => typeof input === 'string' ? parseYaml(input) : input

export function readRules(input: Input): Rule[] {
  const { rules } = parsed(input).data
  if (rules == null) return []
  if (!Array.isArray(rules) || rules.some(r => typeof r !== 'string')) throw new Error('string_list_required')
  return rules.map(parseRule)
}

function nodeAt(yaml: ParsedYaml, path: Path): ParsedNode | undefined {
  const node = yaml.doc.getIn(path, true)
  if (isNode(node)) return node as ParsedNode
}

function line(yaml: ParsedYaml, node?: Node | null) {
  return node?.range ? yaml.lines.linePos(node.range[0]).line : undefined
}

// All lines are one-based, like CodeMirror. Rule and group indices are zero-based.
export function findKeyLine(input: Input, key: string | Path) {
  const yaml = parsed(input)
  const path = typeof key === 'string' ? key.split('.') : key
  const parent = nodeAt(yaml, path.slice(0, -1))
  if (isMap(parent)) {
    const pair = parent.items.find(p => isScalar(p.key) && p.key.value === path.at(-1))
    return line(yaml, pair?.key)
  }
  return line(yaml, nodeAt(yaml, path))
}

export const findSectionLine = (input: Input, section: string) => findKeyLine(input, [section])
export const findRuleLine = (input: Input, index: number) => findKeyLine(input, ['rules', index])
export function findGroupLine(input: Input, group: string | number) {
  const yaml = parsed(input)
  const index = typeof group === 'string' ? yaml.groups.findIndex(g => g.name === group) : group
  return findKeyLine(yaml, ['proxy-groups', index])
}

function splice(source: string, start: number, end: number, value: string) {
  return source.slice(0, start) + value + source.slice(end)
}

function lineStart(source: string, offset: number) {
  return source.lastIndexOf('\n', offset - 1) + 1
}

function afterLine(source: string, offset: number) {
  if (source[offset - 1] === '\n') return offset
  const newline = source.indexOf('\n', offset)
  return newline < 0 ? source.length : newline + 1
}

function insertLine({ source, eol }: ParsedYaml, offset: number, text: string) {
  const prefix = offset && source[offset - 1] !== '\n' ? eol : ''
  const suffix = offset === source.length && !source.endsWith('\n') ? '' : eol
  return splice(source, offset, offset, prefix + text + suffix)
}

function block(value: YamlValue, indent: number, eol: string) {
  return stringify(value, { lineWidth: 0 }).trimEnd().replaceAll('\n', eol + ' '.repeat(indent))
}

function appendKey(yaml: ParsedYaml, parent: YAMLMap.Parsed, key: string, value: YamlValue) {
  const { source, eol } = yaml
  const [, end] = parent.range
  if (parent.flow) {
    const entry = JSON.stringify(key) + ': ' + JSON.stringify(value)
    return splice(source, parent.range[0] + 1, parent.range[0] + 1, entry + (parent.items.length ? ', ' : ''))
  }
  const indent = parent.srcToken!.indent
  const entry = ' '.repeat(indent) + block({ [key]: value }, indent, eol)
  return insertLine(yaml, afterLine(source, end), entry)
}

// Write just the requested path. String-array paths also support DNS keys containing dots.
export function setYamlValue(input: Input, path: Path, value: YamlValue): string {
  const yaml = parsed(input)
  const { source, eol } = yaml
  const key = path.at(-1)
  if (key === undefined) throw new Error('missing_path')
  const parentPath = path.slice(0, -1)
  const parent = nodeAt(yaml, parentPath)
  const node = nodeAt(yaml, path)
  if (!node) {
    if (typeof key !== 'string') throw new RangeError('unknown_index')
    if (isMap(parent)) return appendKey(yaml, parent, key, value)
    if (!parent || (isScalar(parent) && parent.value == null)) {
      return setYamlValue(yaml, parentPath, { [key]: value })
    }
    throw new Error('invalid_path')
  }
  if (isScalar(node) && node.value === value) return source
  const [start, end] = node.range
  const indent = start - lineStart(source, start)
  const flow = (isMap(parent) || isSeq(parent)) && parent.flow
  const inline = flow || (isSeq(node) || isMap(node)) && node.flow ||
    (isScalar(node) && typeof value === 'object' && value !== null)
  let text: string
  if (typeof value === 'string' && isScalar(node) && node.type === 'QUOTE_SINGLE' && !/[\r\n]/.test(value)) {
    text = "'" + value.replaceAll("'", "''") + "'"
  } else if (inline || (typeof value === 'string' &&
    (/[\r\n]/.test(value) || isScalar(node) && node.type === 'QUOTE_DOUBLE'))) {
    text = JSON.stringify(value)
  } else {
    text = block(value, indent, eol)
  }
  if (start === end && source[start - 1] === ':') text = ' ' + text
  if (source[end - 1] === '\n' && end > start) text += eol
  return splice(source, start, end, text)
}

function removeFlowItem(source: string, collection: YAMLMap.Parsed | YAMLSeq.Parsed, index: number, start: number, end: number) {
  const token = collection.srcToken!
  const comma = (i: number) => token.items[i]?.start.find(t => t.type === 'comma')?.offset
  const next = comma(index + 1)
  return next == null
    ? splice(source, comma(index) ?? start, end, '')
    : splice(source, start, next + 1, '')
}

export function removeYamlKey(input: Input, path: Path): string {
  const yaml = parsed(input)
  const { source } = yaml
  const parent = nodeAt(yaml, path.slice(0, -1))
  if (!isMap(parent)) return source
  const index = parent.items.findIndex(p => isScalar(p.key) && p.key.value === path.at(-1))
  if (index < 0) return source
  const { key, value } = parent.items[index]
  const start = key.range[0]
  const end = (value ?? key).range[1]
  if (parent.flow) return removeFlowItem(source, parent, index, start, end)
  if (parent.items.length === 1) {
    return splice(source, start, end, '{}' + (source[end - 1] === '\n' ? yaml.eol : ''))
  }
  const from = lineStart(source, start)
  // The first key of a block group can share its line with the sequence dash.
  if (source.slice(from, start).includes('-')) return splice(source, start, parent.items[index + 1].key.range[0], '')
  return splice(source, from, afterLine(source, end), '')
}

export function ensureRuleProvider(input: Input, name: string, provider: { [key: string]: YamlValue }) {
  const yaml = parsed(input)
  return yaml.doc.hasIn(['rule-providers', name]) ? yaml.source : setYamlValue(yaml, ['rule-providers', name], provider)
}

export function removeRuleProvider(input: Input, name: string) {
  const yaml = parsed(input)
  if (!yaml.doc.hasIn(['rule-providers', name])) return yaml.source
  return Object.keys(mapping(yaml.data['rule-providers'])).length === 1
    ? removeYamlKey(yaml, ['rule-providers']) : removeYamlKey(yaml, ['rule-providers', name])
}

export function appendStrings(input: Input, path: Path, values: readonly string[]) {
  const yaml = parsed(input)
  const seq = nodeAt(yaml, path)
  if (!isSeq(seq)) return setYamlValue(yaml, path, values)
  if (!values.length) return yaml.source
  if (seq.flow) {
    const at = seq.items.at(-1)?.range[1] ?? seq.range[0] + 1
    const items = values.map(v => JSON.stringify(v)).join(', ')
    return splice(yaml.source, at, at, (seq.items.length ? ', ' : '') + items)
  }
  const indent = seq.srcToken!.indent
  const body = ' '.repeat(indent) + block(values, indent, yaml.eol)
  return insertLine(yaml, afterLine(yaml.source, seq.range[1]), body)
}

function ruleSequence(yaml: ParsedYaml): YAMLSeq.Parsed {
  const seq = nodeAt(yaml, ['rules'])
  if (!isSeq(seq) || seq.items.some(n => !isScalar(n) || typeof n.value !== 'string')) throw new Error('string_list_required')
  return seq
}

export function replaceRule(input: Input, index: number, raw: string) {
  const yaml = parsed(input)
  const node = nodeAt(yaml, ['rules', index])
  if (!isScalar(node) || typeof node.value !== 'string') throw new RangeError('unknown_rule')
  return setYamlValue(yaml, ['rules', index], raw)
}

export function updateRuleTarget(input: Input, indices: number | readonly number[], target: string) {
  const yaml = parsed(input)
  const rules = readRules(yaml)
  if (!target || target !== target.trim() || /[,\r\n]/.test(target)) throw new Error('invalid_target')
  const seq = ruleSequence(yaml)
  // Applying later offsets first keeps every remaining source range valid.
  let source = yaml.source
  const selected = typeof indices === 'number' ? [indices] : [...new Set(indices)]
  for (const index of selected.sort((a, b) => b - a)) {
    const rule = rules[index]
    if (!rule?.target) throw new RangeError('unknown_rule_target')
    if (rule.target === target) continue
    const node = seq.items[index]
    const [start, end] = node.range
    // Patch literal actions in place, even inside a block scalar with a header
    // comment. Escaped YAML or special characters require scalar encoding.
    const body = node.srcToken?.type === 'block-scalar' ? end - node.srcToken.source.length : start
    const offset = source.slice(body, end).indexOf(rule.raw.trimEnd())
    if (offset >= 0 && /^[\p{L}\p{N}_ .-]+$/u.test(target)) {
      const at = body + offset + rule.targetOffset
      source = splice(source, at, at + rule.target.length, target)
    } else {
      const raw = splice(rule.raw, rule.targetOffset, rule.targetOffset + rule.target.length, target)
      source = replaceRule({ ...yaml, source }, index, raw)
    }
  }
  return source
}

function ruleSpan(yaml: ParsedYaml, seq: YAMLSeq.Parsed, index: number) {
  const node = seq.items[index]
  if (!node) throw new RangeError('unknown_rule')
  const [start, end] = node.range
  if (seq.flow) return { start, end }
  const dash = seq.srcToken!.items[index].start.find(t => t.type === 'seq-item-ind')!
  let from = lineStart(yaml.source, dash.offset)
  // Carry adjacent documentation with its rule, but leave blank separators in place.
  while (from > 0) {
    const before = lineStart(yaml.source, from - 1)
    if (!yaml.source.slice(before, from).trimStart().startsWith('#')) break
    from = before
  }
  return { start: from, end: afterLine(yaml.source, end) }
}

export function insertRule(input: Input, index: number, raw: string): string {
  return insertRules(input, index, [raw])
}

export function insertRules(input: Input, index: number, items: readonly string[]): string {
  const yaml = parsed(input)
  const { source } = yaml
  if (!items.length) return source
  if (yaml.data.rules == null && index === 0) return setYamlValue(yaml, ['rules'], items)
  const seq = ruleSequence(yaml)
  if (!Number.isInteger(index) || index < 0 || index > seq.items.length) throw new RangeError('unknown_rule')
  if (seq.flow) {
    const next = seq.items[index]
    const pos = next?.range[0] ?? seq.items.at(-1)?.range[1] ?? seq.range[0] + 1
    const item = items.map(raw => JSON.stringify(raw)).join(', ')
    return splice(source, pos, pos, next ? item + ', ' : (index ? ', ' : '') + item)
  }
  const pos = index === seq.items.length ? ruleSpan(yaml, seq, index - 1).end : ruleSpan(yaml, seq, index).start
  const indent = seq.srcToken!.indent
  return insertLine(yaml, pos, ' '.repeat(indent) + block(items, indent, yaml.eol))
}

export function deleteRule(input: Input, index: number): string {
  const yaml = parsed(input)
  const seq = ruleSequence(yaml)
  const { start, end } = ruleSpan(yaml, seq, index)
  if (seq.flow) return removeFlowItem(yaml.source, seq, index, start, end)
  if (seq.items.length === 1) return setYamlValue(yaml, ['rules'], [])
  return splice(yaml.source, start, end, '')
}

export function deleteRules(input: Input, indices: number[]) {
  const yaml = parsed(input)
  if (!indices.length) return yaml.source
  const seq = ruleSequence(yaml)
  // Block items do not share separators. Their earlier offsets stay valid.
  return [...new Set(indices)].sort((a, b) => b - a).reduce((source, index) =>
    deleteRule(seq.flow ? source : { ...yaml, source }, index), yaml.source)
}

export function appendGroup(input: Input, group: Record<string, YamlValue>) {
  const yaml = parsed(input)
  const seq = nodeAt(yaml, ['proxy-groups'])
  if (!isSeq(seq)) return setYamlValue(yaml, ['proxy-groups'], [group])
  if (seq.flow) {
    const pos = seq.items.at(-1)?.range[1] ?? seq.range[0] + 1
    return splice(yaml.source, pos, pos, (seq.items.length ? ', ' : '') + JSON.stringify(group))
  }
  const indent = seq.srcToken!.indent
  return insertLine(yaml, afterLine(yaml.source, seq.range[1]), ' '.repeat(indent) + block([group], indent, yaml.eol))
}

export function reorderRule(input: Input, fromIndex: number, toIndex: number) {
  const yaml = parsed(input)
  const { source, eol } = yaml
  const seq = ruleSequence(yaml)
  const from = ruleSpan(yaml, seq, fromIndex)
  const to = ruleSpan(yaml, seq, toIndex)
  if (fromIndex === toIndex) return source
  if (seq.flow) {
    const values = seq.items.map(({ range: [a, b] }) => source.slice(a, b))
    values.splice(toIndex, 0, ...values.splice(fromIndex, 1))
    return seq.items.reduceRight((s, { range: [a, b] }, i) => splice(s, a, b, values[i]), source)
  }
  const start = Math.min(from.start, to.start)
  const end = Math.max(from.end, to.end)
  const chunk = source.slice(from.start, from.end).replace(/\r?\n$/, '')
  const rest = source.slice(start, from.start) + source.slice(from.end, end)
  const parts = [chunk, rest.replace(/\r?\n$/, '')]
  if (fromIndex < toIndex) parts.reverse()
  return splice(source, start, end, parts.join(eol) + (source[end - 1] === '\n' ? eol : ''))
}

const annotations: Record<string, [string, string]> = {
  tun: ['TUN — capture traffic and DNS on the virtual interface.', 'TUN — перехват трафика и DNS на виртуальном интерфейсе.'],
  hosts: ['Hosts — static answers take precedence over DNS.', 'Hosts — статические адреса имеют приоритет над DNS.'],
  dns: ['DNS — choose resolvers independently of traffic lanes.', 'DNS — выбор серверов не зависит от маршрутов сервисов.'],
  sniffer: ['Sniffer — skip non-TLS traffic such as MTProto.', 'Сниффер — исключите протоколы без TLS, например MTProto.'],
  proxies: ['Proxies — TunHub supplies nodes at compile time.', 'Прокси — TunHub добавляет узлы при сборке профиля.'],
  'proxy-groups': ['Proxy groups — empty-fallback only applies to empty pools.', 'Группы — empty-fallback действует только при отсутствии узлов.'],
  'rule-providers': ['Rule providers — remote lists are refreshed on a schedule.', 'Провайдеры правил — удалённые списки обновляются по расписанию.'],
  rules: ['Rules — first match wins. Keep MATCH last.', 'Правила — срабатывает первое совпадение. Оставьте MATCH в конце.'],
}

export type ExportMode = 'exact' | 'clean' | 'commented-en' | 'commented-ru'

export function exportYaml(source: string, mode: ExportMode): string {
  if (mode === 'exact') return source
  const { doc } = parseYaml(source)
  doc.comment = doc.commentBefore = null
  visit(doc, (_, node) => {
    if (isNode(node)) {
      node.comment = node.commentBefore = null
      node.spaceBefore = false
    }
  })
  if (mode !== 'clean' && isMap(doc.contents)) {
    doc.contents.flow = false
    for (const { key } of doc.contents.items) {
      if (isScalar(key) && Object.hasOwn(annotations, String(key.value))) {
        key.spaceBefore = true
        key.commentBefore = ' ' + annotations[String(key.value)][mode === 'commented-en' ? 0 : 1]
      }
    }
  }
  return doc.toString({ lineWidth: 0 })
}

export function removeGroup(input: Input, name: string) {
  const yaml = parsed(input)
  const seq = nodeAt(yaml, ['proxy-groups'])
  const index = yaml.groups.findIndex(g => g.name === name)
  if (index < 0 || !isSeq(seq)) return yaml.source
  if (seq.items.length === 1) return setYamlValue(yaml, ['proxy-groups'], [])
  const { start, end } = ruleSpan(yaml, seq, index)
  return seq.flow ? removeFlowItem(yaml.source, seq, index, start, end) : splice(yaml.source, start, end, '')
}
