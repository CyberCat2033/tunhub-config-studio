import { useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { simulatedNodes, supportsCore, type SimulatedNode } from '@/core/proxyGroups'
import { appendGroup, findGroupLine, removeGroup, removeYamlKey, setYamlValue, strings } from '@/core/yamlEngine'
import { Select, Switch } from './controls'
import { strategies } from './Protection'
import { useStudio } from './studio'

export function SimulationSandbox({ compact = false }: { compact?: boolean }) {
  const { pool, simActive, updatePool, resetSim, core, meta, notify, chaos, t } = useStudio()
  const nodes = pool.customNodes ?? simulatedNodes

  function save(list: readonly SimulatedNode[], oldName?: string, newName?: string) {
    const names = list.map(node => node.name.trim())
    if (names.some(name => !name || /[,\r\n]/.test(name) || ['DIRECT', 'REJECT', 'COMPATIBLE', 'PASS'].includes(name)) ||
      names.length !== new Set(names).size) return notify('Choose unique server names')
    function remap(flags?: Readonly<Record<string, boolean>>) {
      const result = { ...flags }
      if (oldName) {
        if (newName && Object.hasOwn(result, oldName)) result[newName] = result[oldName]
        delete result[oldName]
      }
      return result
    }
    updatePool('Simulation servers updated', prev => ({
      ...prev, customNodes: list, serviceMode: remap(prev.serviceMode), online: remap(prev.online),
    }))
  }

  function update(i: number, patch: Partial<SimulatedNode>) {
    const list = [...nodes]
    list[i] = { ...nodes[i], ...patch, ...(patch.type ? { core: undefined } : {}) }
    save(list, patch.name ? nodes[i].name : undefined, patch.name)
  }

  const toggleAwg = () => updatePool(
    pool.emptyAwgPool ? 'Simulation: AmneziaWG reserve restored' : 'Simulation: AmneziaWG reserve emptied',
    prev => ({ ...prev, emptyAwgPool: !prev.emptyAwgPool }),
  )

  return <section className="sim-box" aria-label="Simulation sandbox">
    <div className="row">
      <span className="pill sky">{meta.session?.active ? 'Session proxies · Simulated availability' : 'Simulation sandbox'}</span>
      <span className="muted">{t(
        'Simulates offline servers or empty pools without modifying base.yml or undo history.',
        'Моделирует недоступные серверы и пустые пулы, не меняя base.yml и историю Undo.',
      )}</span>
      {simActive && <button type="button" className="btn-warn end" onClick={resetSim}><RotateCcw />Reset simulation</button>}
    </div>

    <div className="row">
      <span className="sim-label">Offline test:</span>
      {nodes.map(node => {
        if (core !== 'both' && !supportsCore(node, core)) return null
        const reserve = node.type === 'WireGuard' || node.type === 'AmneziaWG'
        const pruned = Boolean(pool.serviceMode?.[node.name]) || (reserve ? Boolean(pool.emptyAwgPool) : Boolean(pool.emptyFastPool))
        const online = pool.online?.[node.name] !== false
        const label = pool.customNodes ? node.name : reserve ? 'AmneziaWG Reserve' : node.type
        return <button key={node.name} type="button" className={'btn-subtle srv-chip' + (!online || pruned ? ' off' : '')}
          disabled={pruned} aria-pressed={online && !pruned} title={node.name}
          onClick={() => updatePool('Simulation: ' + node.name + (online ? ' offline' : ' online'), prev => ({
            ...prev, online: { ...prev.online, [node.name]: !online },
          }))}>
          <span className={'dot ' + (!online || pruned ? 'coral' : reserve ? 'rose' : 'sage')} />{label}
        </button>
      })}
      <span className="sep" />
      <span className="sim-label">Empty pool:</span>
      <button type="button" className={pool.emptyFastPool ? 'btn-warn' : 'btn-subtle'} onClick={chaos}>
        {pool.emptyFastPool ? 'Restore Fast Pool' : 'Empty Fast Pool'}
      </button>
      <button type="button" className={pool.emptyAwgPool ? 'btn-warn' : 'btn-subtle'} onClick={toggleAwg}>
        {pool.emptyAwgPool ? 'Restore Reserve' : 'Empty Reserve'}
      </button>
    </div>

    {!compact && <div className="stack-sm">
      <p className="muted">{t(
        'Offline servers stay in their pools (last-resort retry). Service Mode removes them before the compiler resolves groups.',
        'Недоступные серверы остаются в группе. Режим обслуживания удаляет их до расчёта состава групп.',
      )}</p>
      {nodes.map(({ name, type }, i) => <div key={name} className="row node-row">
        <input aria-label={'Server ' + (i + 1) + ' name'} maxLength={100} defaultValue={name} onBlur={e => {
          const value = e.target.value.trim()
          if (value !== name) update(i, { name: value })
          e.target.value = name
        }} />
        <Select aria-label={'Protocol for ' + name} value={type === 'AmneziaWG' ? 'WireGuard' : type}
          options={simulatedNodes.map(n => ({ value: n.type, label: n.type === 'WireGuard' ? 'AmneziaWG' : n.type }))}
          onChange={val => update(i, { type: val as SimulatedNode['type'] })} />
        {(['online', 'serviceMode'] as const).map(key => {
          const value = pool[key]?.[name] ?? (key === 'online')
          return <Switch key={key} label={key === 'online' ? 'Online' : 'Service Mode'} checked={value}
            onChange={() => updatePool('Simulation: updated ' + name, prev => ({
              ...prev, [key]: { ...prev[key], [name]: !value },
            }))} />
        })}
        <button type="button" className="btn-icon end" aria-label={'Remove ' + name}
          onClick={() => save(nodes.filter((_, n) => n !== i), name)}><Trash2 /></button>
      </div>)}
      <div className="row">
        <button type="button" className="btn-tonal" onClick={() => {
          let i = nodes.length + 1
          while (nodes.some(n => n.name === 'Mock-' + i)) i++
          save([...nodes, { name: 'Mock-' + i, type: 'VLESS' }])
        }}>+ Add server</button>
        <button type="button" className="btn-subtle" onClick={resetSim}>Reset sandbox</button>
      </div>
    </div>}
  </section>
}

export function Groups() {
  const { yaml, rules, edit, notify, inspectLine, selectLine, line, setSection } = useStudio()
  const [newName, setNewName] = useState('')

  function deleteGroupByName(name: string) {
    if (yaml.groups.length <= 1) return notify('Cannot remove the last remaining proxy group')
    const refs: string[] = []
    for (const g of yaml.groups) {
      if (g.name !== name && strings(g.proxies).includes(name)) refs.push(String(g.name))
    }
    const ruleHits = rules.filter(r => r.target === name).length
    if (ruleHits) refs.push(ruleHits + (ruleHits === 1 ? ' rule' : ' rules'))
    if (refs.length) return notify(`Cannot delete "${name}" — still referenced by ${refs.join(', ')}`)
    edit('Removed group ' + name, s => removeGroup(s, name))
  }

  return <div className="stack">
    <div className="two-col">
      {yaml.groups.map((group, i) => {
        const name = String(group.name)
        const path = ['proxy-groups', i]
        const groupLine = findGroupLine(yaml, i)
        function field(key: string, value: string | number | boolean) {
          edit('Updated ' + key, s => value === '' ? removeYamlKey(s, [...path, key]) : setYamlValue(s, [...path, key], value))
        }
        return <section key={name + '-' + i} className={'card-clean' + (groupLine === line ? ' is-sel' : '')}
          onClick={e => { if (!(e.target instanceof Element && e.target.closest('button,input,select'))) selectLine(groupLine) }}>
          <div className="row">
            <strong className="mono">{name}</strong>
            <span className="pill">{String(group.type)}</span>
            {groupLine && <button type="button" className="line-btn end" onClick={() => inspectLine(groupLine, 'yaml')}>L{groupLine}</button>}
            <button type="button" className="btn-icon tiny btn-danger-icon" aria-label={'Remove group ' + name} title={'Remove group ' + name}
              onClick={() => deleteGroupByName(name)}><Trash2 /></button>
          </div>
          <div className="field-grid">
            <div className="field">
              <span>Strategy</span>
              <Select aria-label={'Strategy for ' + name} value={String(group.type)} options={strategies}
                onChange={val => field('type', val)} />
            </div>
            <div className="field">
              <span>empty-fallback</span>
              <Select aria-label={'empty-fallback for ' + name} value={String(group['empty-fallback'] ?? '')}
                options={[{ value: '', label: 'Default' }, 'REJECT', 'COMPATIBLE', 'DIRECT']}
                onChange={val => field('empty-fallback', val)} />
            </div>
            <label className="field">filter
              <input value={String(group.filter ?? '')} maxLength={256} onChange={e => field('filter', e.target.value)} />
            </label>
            <label className="field">exclude-type
              <input value={String(group['exclude-type'] ?? '')} maxLength={256} onChange={e => field('exclude-type', e.target.value)} />
            </label>
            <label className="field">interval (s)
              <input value={String(group.interval ?? '')} type="number" min={1}
                onChange={e => field('interval', e.target.value ? +e.target.value : '')} />
            </label>
            <div className="field field-switch">
              <Switch label="Hidden" checked={group.hidden === true} onChange={() => field('hidden', !group.hidden)} />
            </div>
          </div>
        </section>
      })}
    </div>

    <form className="quick-add" onSubmit={e => {
      e.preventDefault()
      const name = newName.trim()
      if (edit('Added group', s => {
        if (!name || name.includes(',') || yaml.groups.some(g => g.name === name)) throw new Error('Choose a unique group name')
        return appendGroup(s, { name, type: 'select', 'include-all-proxies': true, 'empty-fallback': 'REJECT' })
      })) setNewName('')
    }}>
      <input aria-label="Group name" value={newName} placeholder="New proxy group name…" onChange={e => setNewName(e.target.value)} />
      <button type="submit" className="btn-tonal">+ Add group</button>
      <button type="button" className="btn-subtle end" onClick={() => setSection('diagnostics')}>Open Diagnostics →</button>
    </form>

    <SimulationSandbox />
  </div>
}
