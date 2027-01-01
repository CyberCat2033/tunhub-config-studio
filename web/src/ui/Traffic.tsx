import { useEffect, useMemo, useState } from 'react'
import { ListChecks, RotateCcw, X } from 'lucide-react'
import { addCustomRule, laneOf } from '@/core/lanes'
import { traceRoute } from '@/core/routeTracer'
import { SimulationSandbox } from './Groups'
import { Highway, type Trace } from './Highway'
import { laneNames, lanes, useStudio } from './studio'

const scenarios: Record<string, string[]> = {
  'Russian Morning': ['gosuslugi.ru', 'sberbank.ru', 'steamcontent.com', 'tiktok.com'],
  'Great Firewall China': ['baidu.com', 'bilibili.com', 'youtube.com', 'github.com', 't.me'],
  'Privacy & QUIC Audit': ['doubleclick.net', 'youtube.com:443/udp', '149.154.167.50:443', 'chatgpt.com'],
}

function toneOf(trace: Trace) {
  if (trace.route.leaked) return 'amber'
  const l = laneOf(trace.route.finalTarget)
  return l === 'direct' ? 'sage' : l === 'block' ? 'coral' : 'rose'
}

function Overrides({ host }: { host: string }) {
  const { edit } = useStudio()
  return <div className="row-nowrap">
    {lanes.map(lane => <button key={lane} type="button" className={'btn-subtle tiny-btn hop-' + lane}
      aria-label={'Override ' + host + ' → ' + laneNames[lane]}
      onClick={() => edit('Updated route for ' + host, source => addCustomRule(source, host, lane))}>
      {laneNames[lane]}
    </button>)}
  </div>
}

export function Traffic() {
  const {
    yaml, region, core, pool, t, traceTarget, runTrace, batchTargets, setBatchTargets, runBatch,
    inspectLine, line,
  } = useStudio()
  const [input, setInput] = useState(traceTarget)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [showMap, setShowMap] = useState(true)

  useEffect(() => { setInput(traceTarget) }, [traceTarget])

  const primary = useMemo(() =>
    traceRoute(yaml, traceTarget, { ...pool, core: core === 'concord' ? 'concord' : 'mihomo' }),
    [yaml, traceTarget, pool, core],
  )
  const concord = useMemo(() =>
    core === 'both' ? traceRoute(yaml, traceTarget, { ...pool, core: 'concord' }) : undefined,
    [yaml, traceTarget, pool, core],
  )

  const activeBatch = batchTargets.length ? batchTargets : [region.probes[0], 'discord.com', 'tiktok.com', 'youtube.com:443/udp']
  const batchRows = useMemo(() => activeBatch.map(target => {
    const m = traceRoute(yaml, target, { ...pool, core: core === 'concord' ? 'concord' : 'mihomo' })
    const c = core === 'both' ? traceRoute(yaml, target, { ...pool, core: 'concord' }) : undefined
    return { primary: m, concord: c }
  }), [yaml, activeBatch, pool, core])

  const chain = primary.route.chain.join(' → ')
  const concordChain = concord?.route.chain.join(' → ')
  const steps = [
    ['Hosts', primary.hosts.addresses.join(', ') || t('No static answer', 'Нет записи')],
    ['Fake-IP', primary.fakeIp.address || primary.fakeIp.pattern || t('Skipped', 'Пропущено')],
    ['Sniffer', (primary.sniffer.active ? t('Inspect', 'Анализ') : t('Skip', 'Пропуск')) + ' · ' + (primary.sniffer.match ?? primary.sniffer.reason)],
    ['DNS', primary.dns.servers.length ? primary.dns.servers.join(' · ') : t('No lookup', 'Без запроса')],
    [primary.rule.line ? 'Winning Rule #' + (primary.rule.index + 1) + ' · L' + primary.rule.line : 'No winning rule', primary.rule.raw ?? '—'],
    ['Proxy Group Chain', concordChain && concordChain !== chain ? 'Mihomo: ' + chain + ' / Concord: ' + concordChain : chain],
  ]

  return <div className="stack">
    <section className="card-clean" aria-label="Route tracer">
      <form className="row" onSubmit={e => { e.preventDefault(); runTrace(input) }}>
        <input className="flex-1" aria-label="Route Lab target" placeholder="Domain, IP or port (e.g. youtube.com:443/udp)"
          value={input} onChange={e => setInput(e.target.value)} />
        <button type="submit" className="btn-primary">Trace</button>
        {region.probes.map(host => <button key={host} type="button" className="btn-subtle"
          onClick={() => runTrace(host)}>{host}</button>)}
        <button type="button" className="btn-subtle end" aria-pressed={showMap} onClick={() => setShowMap(v => !v)}>
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      </form>

      <div className="verdict-inline row" role="status" aria-live="polite">
        <span className={'dot ' + toneOf(primary)} />
        <strong className="mono">{primary.probe.normalized} → {primary.route.finalTarget}</strong>
        {concord && concord.route.finalTarget !== primary.route.finalTarget &&
          <span className="pill amber">Concord: {concord.route.finalTarget}</span>}
        <span className="pill">
          {primary.rule.line ? `Rule #${primary.rule.index + 1} · L${primary.rule.line}` : 'No rule'} · {t('Offline estimate', 'Офлайн-оценка')}
        </span>
        <div className="row end">
          <Overrides host={primary.probe.host} />
          <button type="button" className="btn-tonal" disabled={!primary.rule.line}
            onClick={() => inspectLine(primary.rule.line, 'yaml')}>View rule</button>
        </div>
      </div>

      {showMap && <Highway trace={primary} />}

      <ol className="trace-steps">{steps.map(([title, detail], i) =>
        <li key={title} className={'trace-step' + (i === 4 && line === primary.rule.line ? ' is-sel' : '')}>
          <strong>{i + 1} · {title}</strong>
          <div className="mono">{detail}</div>
        </li>)}
      </ol>

      {primary.conditionalReason?.includes('offline_rule_set:') && <p className="muted">{t(
        'Offline estimate · .mrs lists use representative examples. The live core may match a different rule.',
        'Офлайн-оценка · списки .mrs проверяются на примерах. Ядро может выбрать другое правило.',
      )}</p>}
      {primary.route.conditionalReason && <p className="muted">{t('Selection depends on live core data.', 'Выбор зависит от данных ядра.')} ({primary.route.conditionalReason})</p>}
      {(primary.route.leaked || primary.route.lastResortRetry) && <p className="danger">{primary.route.leaked
        ? t('An empty group sent traffic directly to the ISP.', 'Пустая группа направила трафик провайдеру.')
        : t('All members offline. Retrying the first server.', 'Все узлы недоступны. Повтор на первом сервере.')}</p>}
    </section>

    <SimulationSandbox compact />

    <section className="card-clean" aria-label="Batch route checks">
      <div className="row">
        <h3>Run checks · Batch comparison</h3>
        {Object.entries(scenarios).map(([name, list]) =>
          <button key={name} type="button" className="btn-subtle" onClick={() => {
            setBatchText(list.join('\n'))
            runBatch(list)
          }}>{name}</button>)}
        {batchTargets.length > 0 && <button type="button" className="btn-subtle" onClick={() => setBatchTargets([])}>
          <RotateCcw />Reset list
        </button>}
        <button type="button" className="btn-subtle end" aria-expanded={batchOpen} onClick={() => setBatchOpen(v => !v)}>
          <ListChecks />Custom list
        </button>
      </div>
      {batchOpen && <div className="stack-sm">
        <textarea aria-label="Batch targets" rows={4} value={batchText}
          placeholder="One domain, IP or host:port/proto per line" onChange={e => setBatchText(e.target.value)} />
        <div className="row">
          <button type="button" className="btn-primary" onClick={() => runBatch(batchText.split('\n'))}>Run checks</button>
        </div>
      </div>}
      <div className="table-scroll">
        <table className="rule-table">
          <thead>
            <tr>
              <th>Target</th>
              <th>Rule</th>
              <th>{core === 'both' ? 'Mihomo / Concord' : core === 'concord' ? 'Concord' : 'Mihomo'}</th>
              <th>Override site</th>
            </tr>
          </thead>
          <tbody>
            {batchRows.map(({ primary: r, concord: c }, i) => <tr key={i}>
              <td>
                <button type="button" className="btn-subtle tiny-btn mono" onClick={() => runTrace(r.probe.normalized)}>
                  {r.probe.normalized}
                </button>
              </td>
              <td>{r.rule.line ? <button type="button" className="line-btn" onClick={() => inspectLine(r.rule.line, 'yaml')}>L{r.rule.line}</button> : '—'}</td>
              <td>
                <span className={'pill mono ' + toneOf(r)}>
                  {r.route.finalTarget}{c && ' / ' + c.route.finalTarget}{r.route.lastResortRetry && ' · Retry'}
                </span>
              </td>
              <td>
                <div className="row-nowrap">
                  <Overrides host={r.probe.host} />
                  {activeBatch.length > 1 && <button type="button" className="btn-icon tiny btn-danger-icon"
                    aria-label={'Remove ' + r.probe.normalized + ' from check list'}
                    onClick={() => setBatchTargets(activeBatch.filter((_, idx) => idx !== i))}><X /></button>}
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  </div>
}
