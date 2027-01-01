import { useEffect, useState } from 'react'
import { Copy, Download, FolderOpen, Trash2 } from 'lucide-react'
import { saveToTunHubTemplates } from '@/core/companionApi'
import { presets, type PresetId } from '@/core/presets'
import { applyRegion, buildCustomRegion, regions } from '@/core/regions'
import { exportYaml, type ExportMode } from '@/core/yamlEngine'
import { download, readFile, Select } from './controls'
import { message, useStudio } from './studio'

const recipes: [PresetId | 'china', string, string, string][] = [
  ['daily', 'Daily Driver', 'Direct local services and updates. VPN for the rest.', 'Местные сервисы и обновления напрямую, остальное через VPN.'],
  ['china', 'China GFW', 'Local apps use AliDNS. Foreign sites use Smart VPN.', 'Местные приложения используют AliDNS, зарубежные сайты — VPN.'],
  ['ghost', 'Ghost Mode', 'Move local sites and downloads to VPN. Block ads.', 'Местные сайты и загрузки через VPN, реклама блокируется.'],
  ['gamer', 'Gamer Zero-Lag', 'Allow UDP 443 and check servers more often.', 'Разрешить UDP 443 и чаще проверять серверы.'],
  ['battery', 'Battery Saver', 'Use DoT and space out server checks.', 'Использовать DoT и реже проверять серверы.'],
  ['privacy', 'Privacy + AdBlock', 'Block ads and stop saving address mappings and selections.', 'Блокировать рекламу и не сохранять адреса и выбор сервера.'],
  ['dualcore', 'Dual-Core Safe', 'Use shared protocols in the primary pool.', 'Общие для обоих ядер протоколы в основном пуле.'],
]

export function Transfers({ compact = false }: { compact?: boolean }) {
  const { lang, source, change, notify, meta, t } = useStudio()
  const [paste, setPaste] = useState('')
  const [mode, setMode] = useState<ExportMode>('exact')
  const [name, setName] = useState('base.yml')

  useEffect(() => {
    setMode(previous => previous.startsWith('commented') ? `commented-${lang}` : previous)
  }, [lang])

  function load(text: string) {
    if (change('Imported YAML', { source: text, enabled: [] }, true)) setPaste('')
  }

  async function file(selected?: File) {
    if (!selected) return
    try { load(await readFile(selected, 262144)) } catch (error) { notify(message(error)) }
  }

  async function send(action: 'copy' | 'download' | 'save') {
    try {
      const content = exportYaml(source, mode)
      if (action === 'copy') await navigator.clipboard.writeText(content)
      if (action === 'download') download('base.yml', content, 'application/yaml')
      if (action === 'save') await saveToTunHubTemplates(name, content)
      notify(action === 'copy' ? 'Copied YAML' : action === 'save' ? 'Template saved' : 'Download started')
    } catch (error) { notify(message(error)) }
  }

  return <section className={compact ? 'stack' : 'card-clean'} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault()
    void file(e.dataTransfer.files[0])
  }}>
    {!compact && <h3>Import &amp; Export</h3>}
    <div className="stack-sm">
      <div className="field">
        <span>Export format</span>
        <Select aria-label="Export mode" value={mode}
          options={[
            { value: 'exact', label: 'Exact Lossless' },
            { value: 'clean', label: 'Clean' },
            { value: 'commented-en', label: 'Commented EN' },
            { value: 'commented-ru', label: 'Commented RU' },
          ]}
          onChange={val => setMode(val as ExportMode)} />
      </div>
      <div className="row">
        <button type="button" className="btn-primary" onClick={() => send('download')}><Download />Download base.yml</button>
        <button type="button" className="btn-subtle" onClick={() => send('copy')}><Copy />Copy YAML</button>
      </div>
      {meta.connected && <div className="row">
        <input className="flex-1" aria-label="Template filename" value={name} onChange={e => setName(e.target.value)} />
        <button type="button" className="btn-tonal" disabled={!name.trim()} onClick={() => send('save')}>Save to TunHub Templates</button>
      </div>}
    </div>

    <hr className="divider" />

    <div className="stack-sm">
      <strong>Import base.yml</strong>
      <p className="muted">{t('Drop a .yml file here, pick a file, or paste YAML.', 'Перетащите .yml сюда, выберите файл или вставьте YAML.')}</p>
      <input type="file" aria-label="Import YAML" accept=".yml,.yaml" onChange={e => {
        void file(e.target.files?.[0]); e.target.value = ''
      }} />
      <textarea aria-label="Paste YAML" value={paste} rows={compact ? 3 : 4}
        onChange={e => setPaste(e.target.value)} placeholder="Paste YAML here…" />
      <div className="row">
        <button type="button" className="btn-tonal" disabled={!paste.trim()} onClick={() => load(paste)}>Import pasted YAML</button>
      </div>
    </div>
  </section>
}

export function Recipes() {
  const { source, slots, change, notify, region, chooseRegion, t } = useStudio()
  const [name, setName] = useState('')

  return <div className="stack">
    <section className="card-clean" aria-label="Region selector">
      <h3>Region</h3>
      <div className="row">
        {Object.values(regions).map(item => <button key={item.id} type="button"
          className={'btn-subtle' + (region.id === item.id ? ' is-active' : '')}
          aria-pressed={region.id === item.id} onClick={() => chooseRegion(item)}>{item.name}</button>)}
      </div>
      <form className="row" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        try {
          const dns = String(data.get('dns')).trim()
          chooseRegion(buildCustomRegion(String(data.get('iso')), { splitDns: dns || undefined }))
        } catch (error) { notify(message(error)) }
      }}>
        <input aria-label="Two-letter ISO code" name="iso" required pattern="[a-zA-Z]{2}" maxLength={2} placeholder="ISO · TR" style={{ width: 96 }} />
        <input className="flex-1" aria-label="Split-DNS resolver" name="dns" placeholder="Optional split DNS resolver" />
        <button type="submit" className="btn-tonal">Build custom region</button>
      </form>
      <p className="muted">{t(
        'Custom regions use the country suffix and conventional MetaCubeX paths. Check list availability before deployment.',
        'Регион использует доменную зону и стандартные пути MetaCubeX. Проверьте доступность списков перед запуском.',
      )}</p>
    </section>

    <section className="stack-sm" aria-label="Starter recipes">
      <h3>Starter Recipes</h3>
      <div className="recipes-grid">
        {recipes.map(([id, title, en, ru]) => <button key={id} type="button" className="recipe-card" onClick={() =>
          change('Applied ' + title, () => ({
            source: id === 'china' ? applyRegion(presets.daily.yaml, 'cn') : presets[id].yaml, enabled: [],
          }))}>
          <strong>{title}</strong>
          <span>{t(en, ru)}</span>
        </button>)}
      </div>
    </section>

    <div className="two-col">
      <section className="card-clean" aria-label="Saved config snapshots">
        <h3>Saved Config Snapshots</h3>
        <form className="row" onSubmit={e => {
          e.preventDefault()
          if (!name.trim()) return
          change('Snapshot saved', { slots: [...slots.filter(s => s.name !== name.trim()), { name: name.trim(), source }] })
          setName('')
        }}>
          <input className="flex-1" required maxLength={80} aria-label="Snapshot name" placeholder="Snapshot name…"
            value={name} onChange={e => setName(e.target.value)} />
          <button type="submit" className="btn-tonal">Save snapshot</button>
        </form>
        {!slots.length && <p className="muted">{t('No saved snapshots yet.', 'Сохранённых снимков пока нет.')}</p>}
        {slots.map((slot, i) => <div key={slot.name} className="setting-row compact-row">
          <div className="setting-info"><div className="setting-name">{slot.name}</div></div>
          <button type="button" className="btn-subtle" onClick={() => change('Loaded ' + slot.name, { source: slot.source, enabled: [] })}>
            <FolderOpen />Load
          </button>
          <button type="button" className="btn-icon" aria-label={'Delete ' + slot.name}
            onClick={() => change('Snapshot deleted', { slots: slots.filter((_, n) => n !== i) })}><Trash2 /></button>
        </div>)}
      </section>
      <Transfers />
    </div>
  </div>
}
