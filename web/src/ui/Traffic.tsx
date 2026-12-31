import { useMemo, useState } from 'react'
import { ListChecks, Radar } from 'lucide-react'
import { addCustomRule } from '@/core/lanes'
import { simulatedNodes } from '@/core/proxyGroups'
import { parseProbeInput, traceRoute } from '@/core/routeTracer'
import { Highway, pathFor, type Trace } from './Highway'
import { lanes, laneNames, useStudio } from './studio'

const scenarios = {
  'Russian Morning': ['gosuslugi.ru', 'sberbank.ru', 'steamcontent.com', 'tiktok.com'],
  'Great Firewall China': ['baidu.com', 'bilibili.com', 'youtube.com', 'github.com', 't.me'],
  'Privacy & QUIC Audit': ['doubleclick.net', 'youtube.com:443/udp', '149.154.167.50:443', 'chatgpt.com'],
}

function Overrides({ trace }: { trace: Trace }) {
  const { edit, tick } = useStudio()
  const host = trace.probe.host
  return <div className="row">{lanes.map(lane =>
    <button className={'hop ' + lane} key={lane} aria-label={'Override ' + host + ' → ' + laneNames[lane]} onClick={() => {
      if (edit('Updated route for ' + host, source => addCustomRule(source, host, lane))) tick(0)
    }}>{laneNames[lane]}</button>)}</div>
}

function Details({ trace, concord }: { trace: Trace; concord?: Trace }) {
  const { t, xray, setLine, line } = useStudio()
  const { probe, hosts, fakeIp, sniffer, dns, rule, route } = trace
  const chain = route.chain.join(' → ')
  const second = concord?.route.chain.join(' → ')
  const steps = [
    ['Hosts', hosts.addresses.join(', ') || t('No static answer', 'Нет записи')],
    ['Fake-IP', fakeIp.address || fakeIp.pattern || t('Skipped', 'Пропущено')],
    ['Sniffer', (sniffer.active ? t('Inspect', 'Анализ') : t('Skip', 'Пропуск')) + ' · ' + (sniffer.match ?? sniffer.reason)],
    ['DNS', dns.servers.length ? dns.servers.join(' · ') : t('No lookup', 'Без запроса')],
    [rule.line ? 'Winning Rule #' + (rule.index + 1) + ' · Line ' + rule.line : 'No winning rule', rule.raw ?? '—'],
    ['Proxy Group Chain', second && second !== chain ? 'Mihomo · ' + chain + ' / Concord · ' + second : chain],
  ]
  return <article className="trace-card">
    <h3>Trace breakdown · {probe.normalized}</h3>
    <ol className="steps">{steps.map(([title, detail], i) =>
      <li key={title} className={i === 4 && line === rule.line ? 'selected' : ''}>
        <strong>{i + 1} · {title}</strong><div>{detail}</div>
      </li>)}</ol>
    {trace.conditionalReason?.includes('offline_rule_set:') && <p>{t(
      'Offline estimate · .mrs lists use representative examples. The live core may match a different rule.',
      'Офлайн-оценка · списки .mrs проверяются на примерах. Ядро может выбрать другое правило.')}</p>}
    {route.conditionalReason && <p>{t('Selection depends on live core data.', 'Выбор зависит от данных ядра.')} ({route.conditionalReason})</p>}
    {(route.leaked || route.lastResortRetry) && <p className="danger">{route.leaked ?
      t('An empty group sent traffic directly to the ISP.', 'Пустая группа направила трафик провайдеру.') :
      t('All members offline. Retrying the first server.', 'Все узлы недоступны. Повтор на первом сервере.')}</p>}
    <div className="row"><b>Override site →</b><Overrides trace={trace} />
      <button className="end tonal" disabled={!rule.line} onFocus={() => setLine(rule.line ?? 1)}
        onClick={() => xray(rule.line)}>Open in X-Ray YAML</button></div>
  </article>
}

function Servers() {
  const { core, setCore, pool, change, chaos, setBurst } = useStudio()
  return <div className="row servers">
    {(pool.customNodes ?? simulatedNodes).map(node => {
      if (core === 'mihomo' && node.type === 'Naive' || core === 'concord' && node.type === 'TrustTunnel') return null
      const reserve = node.type === 'WireGuard' || node.type === 'AmneziaWG'
      const pruned = pool.serviceMode?.[node.name] || (reserve ? pool.emptyAwgPool : pool.emptyFastPool)
      const online = pool.online?.[node.name] !== false
      return <button key={node.name} className={'srv-pill' + (!online || pruned ? ' off' : '')} disabled={pruned}
        aria-pressed={online && !pruned} title={node.name} onClick={() => {
          change(node.name + (online ? ' offline' : ' online'), { pool: {
            ...pool, online: { ...pool.online, [node.name]: !online },
          } })
          setBurst(['youtube.com'])
        }}><span className="led" />{pool.customNodes ? node.name : reserve ? 'AmneziaWG Reserve' : node.type}</button>
    })}
    <button className="srv-pill chaos" onClick={chaos}>{pool.emptyFastPool ? 'Restore Fast Pool' : 'Empty Fast Pool'}</button>
    <label className="row end">Core<select value={core} onChange={e => setCore(e.target.value as typeof core)}>
      <option value="both">Both</option><option value="mihomo">Mihomo</option><option value="concord">Concord</option>
    </select></label>
  </div>
}

export function Traffic() {
  const { yaml, region, burst, setBurst, core, pool, t, tick, notify, setLine } = useStudio()
  const [input, setInput] = useState('')
  const [batch, setBatch] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [result, setResult] = useState<string[]>()
  function run(list: string[]) {
    const items = list.map(s => s.trim()).filter(Boolean)
    if (!items.length || items.length > 64) return notify('Enter 1–64 targets')
    for (const item of items) {
      try { parseProbeInput(item) } catch { return notify('Invalid domain or IP · ' + item) }
    }
    setResult(items)
    setBurst(items)
    tick(1)
    if (items.length === 1) {
      setInput(items[0])
      setLine(traceRoute(yaml, items[0], { ...pool, core: core === 'both' ? 'mihomo' : core }).rule.line ?? 1)
    }
  }
  const traces = useMemo(() => {
    const targets = burst.length ? burst : [region.probes[0], 'discord.com', 'youtube.com:443/udp']
    return targets.map(input => traceRoute(yaml, input, { ...pool, core: core === 'both' ? 'mihomo' : core }))
  }, [yaml, burst, region, core, pool])
  const compared = useMemo(() => core === 'both'
    ? traces.map(r => traceRoute(yaml, r.probe, { ...pool, core: 'concord' })) : [], [traces, yaml, core, pool])
  const detailed = result === burst
  return <section className="stage" id="traffic" aria-label="Live traffic simulation">
    <div className="stage-head">
      <h2 className="row"><Radar /> Live Traffic Highway</h2>
      <span className="stage-sub">{t('Offline simulation · no traffic leaves this device', 'Офлайн-модель · трафик остаётся на устройстве')}</span>
    </div>
    <form className="row tester" onSubmit={e => { e.preventDefault(); run([input]) }}>
      <input id="probe" aria-label="Domain, IP or port" placeholder="Domain, IP or port   ·   discord.com   ·   /" value={input} onChange={e => setInput(e.target.value)} />
      <button className="primary">Trace</button>
      <button type="button" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}><ListChecks />Test Multiple</button>
      {region.probes.map(host => <button key={host} type="button" className="sample" onClick={() => run([host])}>{host}</button>)}
    </form>
    {drawer && <div className="stack batch">
      <textarea aria-label="Batch targets" value={batch} rows={4} placeholder="One domain or IP per line" onChange={e => setBatch(e.target.value)} />
      <div className="row"><button className="primary" onClick={() => run(batch.split('\n'))}>Run race</button>
        {Object.entries(scenarios).map(([name, list]) => <button key={name}
          onClick={() => { setBatch(list.join('\n')); run(list) }}>{name}</button>)}
      </div>
    </div>}
    <Highway traces={traces} />
    <Servers />
    <div className="log-strip" aria-live="polite">{traces.slice(0, 6).map((r, i) => {
      const other = compared[i]?.route.finalTarget
      return <span key={i} className={'log-chip ' + pathFor(r)}>{r.probe.host} → {r.route.finalTarget}
        {other && other !== r.route.finalTarget && ' / ' + other}{r.route.lastResortRetry && ' · Retry'}</span>
    })}</div>
    {detailed && traces.length === 1 && <Details trace={traces[0]} concord={compared[0]} />}
    {detailed && traces.length > 1 && <div className="table-scroll">
      <table><caption>Batch race · {t('Offline estimates', 'Офлайн-оценка')}</caption>
        <thead><tr><th>Target</th><th>Rule</th><th>{core === 'both' ? 'Mihomo / Concord' : 'Result'}</th><th>Override site</th></tr></thead>
        <tbody>{traces.map((r, i) => <tr key={i}><td><button onClick={() => run([r.probe.normalized])}>{r.probe.normalized}</button></td>
          <td>{r.rule.line ? 'Line ' + r.rule.line : '—'}</td><td>{r.route.finalTarget}{compared[i] && ' / ' + compared[i].route.finalTarget}</td>
          <td><Overrides trace={r} /></td></tr>)}</tbody>
      </table>
    </div>}
  </section>
}
