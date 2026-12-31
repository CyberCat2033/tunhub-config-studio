import { useState } from 'react'
import { Download, Trash2 } from 'lucide-react'
import {
  applyExtensionPack, builtInPacks, disableExtensionPack, packByteLimit, validateExtensionPack, type ExtensionPack,
} from '@/core/extensionPacks'
import { download, readFile, Switch } from './controls'
import { lanes, laneNames, message, useStudio } from './studio'

function Wizard({ save }: { save: (pack: ExtensionPack) => void }) {
  const { lang, t } = useStudio()
  const [values, setValues] = useState({
    id: 'my-sites', en: 'My sites', ru: 'Мои сайты', summary: 'Route my chosen sites together.',
    translation: 'Единый маршрут для выбранных сайтов.', lane: 'vpn', domains: '', filter: '',
    url: '', file: './sites.mrs', behavior: 'domain',
  })
  const field = (key: keyof typeof values) => ({
    value: values[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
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
  return <section className="panel stack">
    <h3>Create My Own Pack</h3>
    <div className="pair">
      <form className="stack" onSubmit={e => { e.preventDefault(); if (valid) save(valid) }}>
        <label>Pack ID<input {...field('id')} /></label>
        <div className="pair">
          <label>Name · EN<input {...field('en')} /></label><label>Name · RU<input {...field('ru')} /></label>
          <label>Description · EN<textarea {...field('summary')} /></label>
          <label>Description · RU<textarea {...field('translation')} /></label>
        </div>
        <label>Destination<select {...field('lane')}>{lanes.map(l => <option key={l} value={l}>{laneNames[l]}</option>)}</select></label>
        <label>Domains<textarea {...field('domains')} rows={3} placeholder="example.com" /></label>
        <label>Optional server filter<input {...field('filter')} placeholder="^VLESS-" /></label>
        <label>Optional HTTPS provider<input {...field('url')} placeholder="https://example.com/sites.mrs" /></label>
        {url && <div className="pair"><label>Relative path<input {...field('file')} /></label>
          <label>Behavior<select {...field('behavior')}><option>domain</option><option>ipcidr</option></select></label></div>}
        <button className="primary" disabled={!valid}>Save custom pack</button>
      </form>
      <div className="stack"><h3>Live preview</h3>
        <p>{valid ? valid.description[lang] : t('Add a domain or provider and review validation below.', 'Добавьте домен или список и проверьте результат.')}</p>
        <strong role="status" className={valid ? 'safe' : 'danger'}>{valid ? 'Valid extension-pack-v1' : error}</strong>
        <pre>{JSON.stringify(draft, null, 2)}</pre>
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
    <div className="row"><h2>Tier-1 Extension Packs</h2><button className="primary end" aria-expanded={open}
      onClick={() => setOpen(!open)}>Create My Own Pack</button></div>
    <p>{t('Packs add local routing instructions. Previewing a pack never downloads its lists.',
      'Пакеты добавляют правила маршрутизации. Предпросмотр не загружает списки.')}</p>
    {issue && <div className="danger" role="alert">{issue}</div>}
    {open && <Wizard save={save} />}
    <div className="shields">{list.map(pack => {
      const active = enabled.some(item => item.pack.id === pack.id)
      return <section key={pack.id} className={'shield' + (active ? ' on' : '')}>
        <Switch label={pack.name.en} checked={active} onChange={() => toggle(pack)} />
        <p>{pack.description[lang]}</p>
        <div className="row foot">
          <button onClick={() => download(pack.id + '.json', JSON.stringify(pack, null, 2))}><Download />Export .json</button>
          {packs.includes(pack) && <button aria-label={'Delete ' + pack.name.en} disabled={active}
            onClick={() => change('Pack deleted', { packs: packs.filter(p => p !== pack) })}><Trash2 /></button>}
        </div>
      </section>
    })}</div>
    <section className="panel stack">
      <h3>Import .json · extension-pack-v1</h3>
      <input type="file" accept=".json,application/json" aria-label="Import extension pack" onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        try { save(await readFile(file, packByteLimit)) } catch (error) { setIssue(message(error)) }
      }} />
      <textarea aria-label="Extension pack JSON" rows={4} value={json} onChange={e => setJson(e.target.value)} placeholder="Paste extension pack JSON" />
      <button disabled={!json.trim()} onClick={() => save(json)}>Import pack</button>
    </section>
  </div>
}
