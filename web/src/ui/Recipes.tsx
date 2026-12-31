import { useEffect, useState } from 'react'
import { Copy, Download, FolderOpen, Trash2 } from 'lucide-react'
import { saveToTunHubTemplates } from '@/core/companionApi'
import { presets, type PresetId } from '@/core/presets'
import { applyRegion, buildCustomRegion, regions } from '@/core/regions'
import { exportYaml, type ExportMode } from '@/core/yamlEngine'
import { download, readFile } from './controls'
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

function Transfers() {
  const { lang, source, change, notify, meta, t } = useStudio()
  const [paste, setPaste] = useState('')
  const [mode, setMode] = useState<ExportMode>('exact')
  useEffect(() => {
    setMode(previous => previous.startsWith('commented') ? `commented-${lang}` : previous)
  }, [lang])
  const [name, setName] = useState('base.yml')
  function load(text: string) {
    if (change('Imported YAML', { source: text, enabled: [] })) setPaste('')
  }
  async function file(file?: File) {
    if (!file) return
    try { load(await readFile(file, 262144)) } catch (error) { notify(message(error)) }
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
  return <section className="panel stack" onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault()
    void file(e.dataTransfer.files[0])
  }}>
    <h3>Import &amp; Export</h3>
    <p>{t('Drop a .yml file here, choose a file or paste a template.', 'Перетащите файл .yml сюда, выберите файл или вставьте шаблон.')}</p>
    <input type="file" aria-label="Import YAML" accept=".yml,.yaml" onChange={e => {
      void file(e.target.files?.[0]); e.target.value = ''
    }} />
    <textarea aria-label="Paste YAML" value={paste} rows={4} onChange={e => setPaste(e.target.value)} placeholder="Paste YAML here" />
    <div className="row"><button disabled={!paste.trim()} onClick={() => load(paste)}>Import pasted YAML</button></div>
    <div className="row">
      <select aria-label="Export mode" value={mode} onChange={e => setMode(e.target.value as ExportMode)}>
        <option value="exact">Exact Lossless</option><option value="clean">Clean</option>
        <option value="commented-en">Commented EN</option><option value="commented-ru">Commented RU</option>
      </select>
      <button onClick={() => send('copy')}><Copy />Copy</button>
      <button className="primary" onClick={() => send('download')}><Download />Download base.yml</button>
    </div>
    {meta.connected && <div className="row">
      <input aria-label="Template filename" value={name} onChange={e => setName(e.target.value)} />
      <button disabled={!name.trim()} onClick={() => send('save')}>Save to TunHub Templates</button>
    </div>}
  </section>
}

export function Recipes() {
  const { source, slots, change, notify, region, chooseRegion, t } = useStudio()
  const [name, setName] = useState('')
  return <div className="stack">
    <section className="panel stack">
      <h2>Region Selector</h2>
      <div className="row">{Object.values(regions).map(item =>
        <button key={item.id} aria-pressed={region.id === item.id} onClick={() => chooseRegion(item)}>{item.name}</button>)}</div>
      <h3>Custom Country</h3>
      <form className="row" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        try {
          const dns = String(data.get('dns')).trim()
          chooseRegion(buildCustomRegion(String(data.get('iso')), { splitDns: dns || undefined }))
        } catch (error) { notify(message(error)) }
      }}>
        <input aria-label="Two-letter ISO code" name="iso" required pattern="[a-zA-Z]{2}" maxLength={2} placeholder="ISO · TR" size={7} />
        <input aria-label="Split-DNS resolver" name="dns" placeholder="Optional split DNS" />
        <button className="tonal">Build region</button>
      </form>
      <p>{t('Custom regions use the country suffix and conventional MetaCubeX paths. Check list availability before deployment.',
        'Регион использует доменную зону и стандартные пути MetaCubeX. Проверьте доступность списков перед запуском.')}</p>
    </section>
    <h2>Starter Recipes</h2>
    <div className="recipes">{recipes.map(([id, name, en, ru]) =>
      <button className="recipe" key={id} onClick={() => change('Applied ' + name, () => ({
        source: id === 'china' ? applyRegion(presets.daily.yaml, 'cn') : presets[id].yaml, enabled: [],
      }))}><strong>{name}</strong><span>{t(en, ru)}</span></button>)}</div>
    <div className="pair">
      <section className="panel stack">
        <h3>Saved Config Slots</h3>
        <form className="row" onSubmit={e => {
          e.preventDefault()
          if (!name.trim()) return
          change('Snapshot saved', { slots: [...slots.filter(s => s.name !== name.trim()), { name: name.trim(), source }] })
          setName('')
        }}>
          <input required maxLength={80} aria-label="Snapshot name" placeholder="Snapshot name" value={name} onChange={e => setName(e.target.value)} />
          <button className="tonal">Save snapshot</button>
        </form>
        {slots.map((slot, i) => <div key={slot.name} className="row">
          <strong>{slot.name}</strong>
          <button className="end" onClick={() => change('Loaded ' + slot.name, { source: slot.source, enabled: [] })}><FolderOpen />Load</button>
          <button aria-label={'Delete ' + slot.name} onClick={() =>
            change('Snapshot deleted', { slots: slots.filter((_, n) => n !== i) })}><Trash2 /></button>
        </div>)}
      </section>
      <Transfers />
    </div>
  </div>
}
