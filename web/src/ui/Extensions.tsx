import { useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import {
  applyExtensionPack, builtInPacks, disableExtensionPack, packByteLimit, validateExtensionPack, type ExtensionPack,
} from '@/core/extensionPacks'
import { download, readFile, Select, Switch } from './controls'
import { lanes, laneNames, message, useStudio } from './studio'

function Wizard({ save, onCancel }: { save: (pack: ExtensionPack) => void; onCancel: () => void }) {
  const { lang, t } = useStudio()
  const [values, setValues] = useState({
    id: 'my-sites', en: 'My sites', ru: 'Мои сайты', summary: 'Route my chosen sites together.',
    translation: 'Единый маршрут для выбранных сайтов.', lane: 'vpn', domains: '', filter: '',
    url: '', file: './sites.mrs', behavior: 'domain',
  })
  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues({ ...values, [key]: e.target.value }),
  })
  const { id, en, ru, summary, translation, lane, filter, url, file, behavior } = values
  const draft = {
    schemaVersion: 1, format: 'tunhub-extension-pack', id, name: { en, ru },
    description: { en: summary, ru: translation },
    domains: values.domains.split(/[\s,]+/).filter(Boolean).map(host => ({ host, lane })),
    ...(filter ? { filter } : {}),
    ...(url ? { providers: [{ name: id + '-list', url, behavior, lane, path: file }] } : {}),
  }
  let valid: ExtensionPack | undefined, error = ''
  try { valid = validateExtensionPack(draft) } catch (issue) { error = message(issue) }

  return <section className="card-clean">
    <div className="row">
      <h3>Create Custom Extension Pack</h3>
      <button type="button" className="btn-subtle end" onClick={onCancel}>Cancel</button>
    </div>
    <div className="two-col">
      <form className="stack-sm" onSubmit={e => { e.preventDefault(); if (valid) save(valid) }}>
        <label className="field">Pack ID<input {...field('id')} /></label>
        <div className="field-grid">
          <label className="field">Name · EN<input {...field('en')} /></label>
          <label className="field">Name · RU<input {...field('ru')} /></label>
          <label className="field">Description · EN<textarea rows={2} {...field('summary')} /></label>
          <label className="field">Description · RU<textarea rows={2} {...field('translation')} /></label>
        </div>
        <div className="field">
          <span>Destination</span>
          <Select aria-label="Destination" value={values.lane}
            options={lanes.map(l => ({ value: l, label: laneNames[l] }))}
            onChange={val => setValues({ ...values, lane: val })} />
        </div>
        <label className="field">Domains<textarea {...field('domains')} rows={3} placeholder="example.com" /></label>
        <label className="field">Optional server filter<input {...field('filter')} placeholder="^VLESS-" /></label>
        <label className="field">Optional HTTPS provider<input {...field('url')} placeholder="https://example.com/sites.mrs" /></label>
        {url && <div className="field-grid">
          <label className="field">Relative path<input {...field('file')} /></label>
          <div className="field">
            <span>Behavior</span>
            <Select aria-label="Behavior" value={values.behavior} options={['domain', 'ipcidr']}
              onChange={val => setValues({ ...values, behavior: val })} />
          </div>
        </div>}
        <div className="row"><button type="submit" className="btn-primary" disabled={!valid}>Save custom pack</button></div>
      </form>
      <div className="stack-sm">
        <strong>Live preview</strong>
        <p className="muted">{valid ? valid.description[lang] : t('Add a domain or provider and review validation below.', 'Добавьте домен или список и проверьте результат.')}</p>
        <strong role="status" className={valid ? 'safe' : 'danger'}>{valid ? 'Valid extension-pack-v1' : error}</strong>
        <pre className="code-preview">{JSON.stringify(draft, null, 2)}</pre>
      </div>
    </div>
  </section>
}

export function Extensions() {
  const { lang, t, packs, enabled, change, source } = useStudio()
  const [open, setOpen] = useState(false)
  const [json, setJson] = useState('')
  const [issue, setIssue] = useState('')
  const list = [...builtInPacks, ...packs]

  function save(input: unknown) {
    try {
      const pack = validateExtensionPack(input)
      if (list.some(p => p.id === pack.id)) throw new Error('Pack ID already exists')
      change('Pack saved', { packs: [...packs, pack] })
      setJson('')
      setIssue('')
      setOpen(false)
    } catch (error) { setIssue(message(error)) }
  }

  function toggle(pack: ExtensionPack) {
    change('Updated ' + pack.name.en, () => {
      const active = enabled.find(p => p.pack.id === pack.id)
      if (active) return {
        source: disableExtensionPack(source, active), enabled: enabled.filter(item => item !== active),
      }
      const previous = pack.region && enabled.find(p => p.pack.region)
      const before = previous ? disableExtensionPack(source, previous) : source
      const after = applyExtensionPack(before, pack)
      return { source: after, enabled: [...enabled.filter(p => p !== previous), { before, after, pack }] }
    })
  }

  return <div className="stack">
    <div className="row">
      <p className="muted">{t('Packs add local routing instructions. Previewing a pack never downloads its lists.',
        'Пакеты добавляют правила маршрутизации. Предпросмотр не загружает списки.')}</p>
      <button type="button" className="btn-primary end" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <Plus />Create My Own Pack
      </button>
    </div>

    {issue && <div className="danger-banner" role="alert">{issue}</div>}
    {open && <Wizard save={save} onCancel={() => setOpen(false)} />}

    <section className="settings-group" aria-label="Extension packs">
      <div className="settings-group-head">
        <span>Tier-1 Extension Packs (extension-pack-v1)</span>
        <span>{enabled.length} active</span>
      </div>
      {list.map(pack => {
        const active = enabled.some(item => item.pack.id === pack.id)
        return <div key={pack.id} className="setting-row">
          <div className="setting-info">
            <div className="setting-name">
              <span>{pack.name.en}</span>
              {pack.region && <span className="pill">{pack.region.toUpperCase()}</span>}
              {active && <span className="pill sage">Active</span>}
            </div>
            <div className="setting-desc">{pack.description[lang]}</div>
          </div>
          <div className="setting-ctrl">
            <button type="button" className="btn-subtle tiny-btn" onClick={() => download(pack.id + '.json', JSON.stringify(pack, null, 2))}>
              <Download />.json
            </button>
            {packs.includes(pack) && <button type="button" className="btn-icon btn-danger-icon" aria-label={'Delete ' + pack.name.en}
              title={'Delete ' + pack.name.en}
              onClick={() => change('Pack deleted', () => {
                const activePack = enabled.find(item => item.pack.id === pack.id)
                return {
                  source: activePack ? disableExtensionPack(source, activePack) : source,
                  enabled: activePack ? enabled.filter(item => item !== activePack) : enabled,
                  packs: packs.filter(p => p !== pack),
                }
              })}><Trash2 /></button>}
            <Switch label={pack.name.en} checked={active} onChange={() => toggle(pack)} hideLabel />
          </div>
        </div>
      })}
    </section>

    <section className="card-clean" aria-label="Import extension pack">
      <h3>Import .json · extension-pack-v1</h3>
      <input type="file" accept=".json,application/json" aria-label="Import extension pack" onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        try { save(await readFile(file, packByteLimit)) } catch (error) { setIssue(message(error)) }
      }} />
      <textarea aria-label="Extension pack JSON" rows={4} value={json}
        onChange={e => setJson(e.target.value)} placeholder="Paste extension pack JSON…" />
      <div className="row">
        <button type="button" className="btn-tonal" disabled={!json.trim()} onClick={() => save(json)}>Import pack</button>
      </div>
    </section>
  </div>
}
