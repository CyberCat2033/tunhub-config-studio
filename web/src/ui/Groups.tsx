import { useEffect, useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { validateWithCore, type CoreCheckResult } from '@/core/companionApi'
import { CompilerClient, type Core, type PreviewResult } from '@/core/compilerClient'
import { compilerInput, simulatedNodes, type SimulatedNode } from '@/core/proxyGroups'
import { appendGroup, findGroupLine, removeYamlKey, setYamlValue } from '@/core/yamlEngine'
import { Switch } from './controls'
import { Findings } from './Lanes'
import { strategies } from './Protection'
import { cores, message, useStudio } from './studio'

function Sandbox() {
  const { pool, change, notify, t } = useStudio()
  const nodes = pool.customNodes ?? simulatedNodes
  function save(list: readonly SimulatedNode[], oldName?: string, newName?: string) {
    const names = list.map(node => node.name.trim())
    if (names.some(name => !name || /[,\r\n]/.test(name) || ['DIRECT','REJECT','COMPATIBLE','PASS'].includes(name)) ||
      names.length !== new Set(names).size) return notify('Choose unique server names')
    function remap(flags?: Readonly<Record<string, boolean>>) {
      const result = { ...flags }
      if (oldName) {
        if (newName && Object.hasOwn(result, oldName)) result[newName] = result[oldName]
        delete result[oldName]
      }
      return result
    }
    change('Mock servers updated', { pool: { ...pool, customNodes: list, serviceMode: remap(pool.serviceMode), online: remap(pool.online) } })
  }
  function update(i: number, patch: Partial<SimulatedNode>) {
    const list = [...nodes]
    list[i] = { ...nodes[i], ...patch, ...(patch.type ? { core: undefined } : {}) }
    save(list, patch.name ? nodes[i].name : undefined, patch.name)
  }
  return <section className="panel stack">
    <h2>Custom Mock Server Sandbox</h2>
    <p>{t('Offline servers stay in their pools. Service Mode removes them before the compiler resolves groups. AmneziaWG uses WireGuard and the default reserve matches names starting with AmneziaWG-.',
      'Недоступные серверы остаются в группе. Режим обслуживания удаляет их до расчёта состава групп. AmneziaWG использует WireGuard, стандартный резерв отбирает имена с префиксом AmneziaWG-.')}</p>
    {nodes.map(({ name, type }, i) => <div key={name} className="row node">
      <input aria-label={'Server ' + (i + 1) + ' name'} maxLength={100} defaultValue={name} onBlur={e => {
        const value = e.target.value.trim()
        if (value !== name) update(i, { name: value })
        e.target.value = name
      }} />
      <select aria-label={'Protocol for ' + name} value={type === 'AmneziaWG' ? 'WireGuard' : type} onChange={e => update(i, { type: e.target.value as SimulatedNode['type'] })}>
        {simulatedNodes.map(n => <option key={n.type} value={n.type}>{n.type === 'WireGuard' ? 'AmneziaWG' : n.type}</option>)}
      </select>
      {(['online', 'serviceMode'] as const).map(key => {
        const value = pool[key]?.[name] ?? (key === 'online')
        return <Switch key={key} label={key === 'online' ? 'Online' : 'Service Mode'} checked={value}
          onChange={() => change('Updated ' + name, { pool: { ...pool, [key]: { ...pool[key], [name]: !value } } })} />
      })}
      <button className="end" aria-label={'Remove ' + name} onClick={() => save(nodes.filter((_, n) => n !== i), name)}><Trash2 /></button>
    </div>)}
    <div className="row">
      <button className="tonal" onClick={() => {
        let i = nodes.length + 1
        while (nodes.some(n => n.name === 'Mock-' + i)) i++
        save([...nodes, { name: 'Mock-' + i, type: 'VLESS' }])
      }}>+ Add server</button>
      <button onClick={() => change('Sandbox reset', { pool: {} })}>Reset sandbox</button>
    </div>
  </section>
}

function Editor() {
  const { yaml, edit, xray, setLine, line } = useStudio()
  const [newName, setNewName] = useState('')
  return <>
    <h2>Proxy Group Editor</h2>
    <div className="shields">{yaml.groups.map((group, i) => {
      const path = ['proxy-groups', i]
      const groupLine = findGroupLine(yaml, i)
      function field(key: string, value: string | number | boolean) {
        edit('Updated ' + key, s => value === '' ? removeYamlKey(s, [...path, key]) : setYamlValue(s, [...path, key], value))
      }
      return <section className={'shield' + (groupLine === line ? ' selected' : '')} key={i} onFocus={() => setLine(groupLine ?? 1)}>
        <div className="row"><h3>{String(group.name)}</h3><button className="end" onClick={() => xray(groupLine)}>X-Ray YAML</button></div>
        <label>Type<select value={String(group.type)} onChange={e => field('type', e.target.value)}>
          {strategies.map(v => <option key={v}>{v}</option>)}</select></label>
        {['filter','exclude-type','interval'].map(key =>
          <label key={key}>{key}<input value={String(group[key] ?? '')} type={key === 'interval' ? 'number' : 'text'} min={1}
            maxLength={256} onChange={e => field(key, key === 'interval' && e.target.value ? +e.target.value : e.target.value)} /></label>)}
        <label>empty-fallback<select value={String(group['empty-fallback'] ?? '')} onChange={e => field('empty-fallback', e.target.value)}>
          <option value="">Default</option><option>REJECT</option><option>COMPATIBLE</option><option>DIRECT</option>
        </select></label>
        <Switch label="Hidden" checked={group.hidden === true} onChange={() => field('hidden', !group.hidden)} />
      </section>
    })}</div>
    <form className="row" onSubmit={e => {
      e.preventDefault()
      const name = newName.trim()
      if (edit('Added group', s => {
        if (!name || name.includes(',') || yaml.groups.some(g => g.name === name)) throw new Error('Choose a unique group name')
        return appendGroup(s, { name, type: 'select', 'include-all-proxies': true, 'empty-fallback': 'REJECT' })
      })) setNewName('')
    }}><input aria-label="Group name" value={newName} placeholder="Group name" onChange={e => setNewName(e.target.value)} />
      <button>+ Add group</button></form>
  </>
}

function Resolution({ core }: { core: Core }) {
  const { source, pool, t } = useStudio()
  const compiler = useMemo(() => new CompilerClient(), [])
  const [result, setResult] = useState<PreviewResult | null>()
  useEffect(() => () => compiler.dispose(), [compiler])
  useEffect(() => {
    let current = true
    setResult(undefined)
    compiler.preview(compilerInput(source, { ...pool, core })).then(data => {
      if (current) setResult(data)
    }).catch(() => { if (current) setResult(null) })
    return () => { current = false }
  }, [source, pool, core, compiler])
  return <section className="panel stack">
    <h3>{core === 'mihomo' ? 'Mihomo' : 'Concord'} · ProfileCompiler</h3>
    {result ? <>
      <strong className={result.hasBlockingErrors ? 'danger' : 'safe'}>{result.hasBlockingErrors ? 'Blocking errors' : 'No blocking errors'}</strong>
      {result.groups.map((group, i) => <div className="mapping" key={i}><b>{group.name}</b> → {
        group.members.join(' · ') || group.fallback || '—'}{!group.complete && t(' (partial preview)', ' (неполный прогноз)')}</div>)}
      {result.diagnostics.map((item, i) => <div key={i} className={item.severity === 'error' ? 'danger' : ''}>
        {item.severity} · {item.code} {item.subject}</div>)}
    </> : result === null ? 'Compiler unavailable' : 'Resolving groups…'}
  </section>
}

function Verification({ selected }: { selected: readonly Core[] }) {
  const { source, meta, connect, notify, t } = useStudio()
  const [providers, setProviders] = useState(false)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<CoreCheckResult[]>([])
  async function check() {
    setBusy(true)
    setResults([])
    try { setResults(await Promise.all(selected.map(core => validateWithCore(source, core, providers)))) }
    catch (error) { notify(message(error)) }
    finally { setBusy(false) }
  }
  return <section className="panel stack">
    <h3>Native Core · THV1 Verification</h3>
    {!meta.connected ? <div className="row">
      <button onClick={connect}>Connect to TunHub</button>
      <p>{t('Native verification requires the local companion.', 'Для проверки ядром нужен локальный помощник.')}</p>
    </div> : <div className="row">
      <label className="row"><input type="checkbox" checked={providers} onChange={e => setProviders(e.target.checked)} />Fetch &amp; Verify Providers</label>
      <button className="primary" disabled={busy} onClick={check}>{busy ? 'Verifying…' : 'Verify with native core'}</button>
      {results.map((r, i) => <strong key={i}>{selected[i]} · {r.status} · {r.code} {r.version} {r.path}</strong>)}
    </div>}
  </section>
}

export function Groups() {
  const { core, source } = useStudio()
  const selected = core === 'both' ? cores : [core]
  return <div className="stack">
    <Editor />
    <Sandbox />
    <h2>Live Diagnostics</h2>
    <div className="pair">{selected.map(c => <Resolution key={c} core={c} />)}</div>
    <div className="panel stack"><h3>Studio Linter</h3><Findings /></div>
    <Verification selected={selected} key={source + core} />
  </div>
}
