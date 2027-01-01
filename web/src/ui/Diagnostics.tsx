import { useEffect, useMemo, useState } from 'react'
import { validateWithCore } from '@/core/companionApi'
import { CompilerClient, type Core, type PreviewResult } from '@/core/compilerClient'
import { compilerInput } from '@/core/proxyGroups'
import { Findings } from './Lanes'
import { cores, message, useStudio } from './studio'

function Resolution({ core }: { core: Core }) {
  const { source, pool, t } = useStudio()
  const compiler = useMemo(() => new CompilerClient(), [])
  const [result, setResult] = useState<PreviewResult | null>()

  useEffect(() => () => compiler.dispose(), [compiler])
  useEffect(() => {
    let active = true
    setResult(undefined)
    compiler.preview(compilerInput(source, { ...pool, core })).then(data => {
      if (active) setResult(data)
    }).catch(() => { if (active) setResult(null) })
    return () => { active = false }
  }, [source, pool, core, compiler])

  const status = result === undefined ? ['Resolving…', '']
    : result === null ? ['Unavailable', 'amber']
      : result.hasBlockingErrors ? ['Blocking errors', 'coral']
        : ['Passed', 'sage']

  return <section className="card-clean">
    <div className="row">
      <h3>{core === 'mihomo' ? 'Mihomo' : 'Concord'} · ProfileCompiler</h3>
      <span className={'pill end ' + status[1]}>{status[0]}</span>
    </div>
    {result ? <div className="stack-sm">
      {result.groups.map((group, i) => <div className="mono compiler-row" key={i}>
        <b>{group.name}</b> → {group.members.join(' · ') || group.fallback || '—'}
        {!group.complete && <span className="muted">{t(' (partial preview)', ' (неполный прогноз)')}</span>}
      </div>)}
      {result.diagnostics.map((item, i) => <div key={i} className={item.severity === 'error' ? 'danger' : 'muted'}>
        {item.severity} · {item.code} {item.subject}
      </div>)}
    </div> : <p className="muted">{result === null ? 'Compiler worker unavailable' : 'Resolving proxy groups…'}</p>}
  </section>
}

export function Diagnostics() {
  const { source, core, findings, meta, connect, notify, thv1Results, setThv1Results, t } = useStudio()
  const [providers, setProviders] = useState(false)
  const [busy, setBusy] = useState(false)
  const selected = core === 'both' ? cores : [core]

  const outdated = thv1Results && (thv1Results.source !== source || thv1Results.core !== core)
  const allValid = thv1Results && !outdated && thv1Results.items.every(i => i.result.status === 'valid')
  const anyInvalid = thv1Results && !outdated && thv1Results.items.some(i => i.result.status === 'invalid')

  const thv1Badge = !meta.connected ? ['Unavailable', '']
    : busy ? ['Verifying…', 'sky']
      : !thv1Results ? ['Not run', '']
        : outdated ? ['Outdated', 'amber']
          : allValid ? ['Passed', 'sage']
            : anyInvalid ? ['Invalid', 'coral']
              : ['Incomplete', 'amber']

  async function verifyNative() {
    setBusy(true)
    try {
      const results = await Promise.all(selected.map(async c => ({ core: c, result: await validateWithCore(source, c, providers) })))
      setThv1Results({ source, core, items: results })
    } catch (error) {
      notify(message(error))
    } finally {
      setBusy(false)
    }
  }

  return <div className="stack">
    <section className="settings-group" aria-label="Studio Linter">
      <div className="settings-group-head">
        <span>1 · Studio Linter</span>
        <span className={'pill ' + (findings.some(f => f.severity === 'error' || f.code === 'missing_empty_fallback_reject') ? 'amber' : findings.length ? 'sky' : 'sage')}>
          {findings.length ? `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}` : 'Passed'}
        </span>
      </div>
      <Findings />
    </section>

    <div className="two-col">
      {selected.map(c => <Resolution key={c} core={c} />)}
    </div>

    <section className="card-clean" aria-label="Native Core THV1 Verification">
      <div className="row">
        <h3>3 · Native Core · THV1 Verification</h3>
        <span className={'pill ' + thv1Badge[1]}>{thv1Badge[0]}</span>
      </div>
      {!meta.connected ? <div className="row">
        <button type="button" className="btn-tonal" onClick={connect}>Connect to TunHub</button>
        <p className="muted">{t('Native verification requires the local companion.', 'Для проверки ядром нужен локальный помощник.')}</p>
      </div> : <>
        <div className="row">
          <label className="row check-label">
            <input type="checkbox" checked={providers} onChange={e => setProviders(e.target.checked)} />
            <span>Fetch &amp; Verify Providers</span>
          </label>
          <button type="button" className="btn-primary end" disabled={busy} onClick={verifyNative}>
            {busy ? 'Verifying…' : 'Verify with native core'}
          </button>
        </div>
        {thv1Results && <div className="stack-sm">
          {outdated && <p className="muted">{t('Configuration changed since the last native run. Re-run to refresh.', 'Конфиг изменился после последней проверки. Запустите снова.')}</p>}
          {thv1Results.items.map(({ core: c, result: r }) => <div key={c} className="mono compiler-row">
            <span className={'pill ' + (r.status === 'valid' ? 'sage' : r.status === 'invalid' ? 'coral' : 'amber')}>{r.status}</span>{' '}
            <b>{c}</b> · {r.code} {r.version ?? ''} {r.path ?? ''}
          </div>)}
        </div>}
      </>}
    </section>
  </div>
}
