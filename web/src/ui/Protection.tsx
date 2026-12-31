import type { ReactNode } from 'react'
import { catalog } from '@/core/catalog'
import { isGeoIp, quicReject } from '@/core/rules'
import { mtprotoNetworks } from '@/core/services'
import { deleteRule, findKeyLine, findRuleLine, insertRule, mapping, removeYamlKey, setYamlValue, strings } from '@/core/yamlEngine'
import { Switch } from './controls'
import { useStudio } from './studio'

export const strategies = ['fallback', 'url-test', 'load-balance', 'select']
const filters = {
  'Hotel Wi-Fi': ['+.msftconnecttest.com', '+.msftncsi.com', 'connectivitycheck.gstatic.com', 'captive.apple.com'],
  'Time & STUN': ['time.*.com', 'time.*.gov', 'time.*.apple.com', 'stun.*.*', 'stun.*.*.*'],
  'Game consoles': ['+.srv.nintendo.net', '+.stun.playstation.net', 'xbox.*.microsoft.com', '+.xboxlive.com'],
}
const split = (value: string) => value.split(/[\s,]+/).filter(Boolean)
function toggleSet(values: string[], group: string[]) {
  return group.every(v => values.includes(v)) ? values.filter(v => !group.includes(v)) : [...new Set([...values, ...group])]
}

function Setting({ title, lab, line, text, checked, toggle, children }: {
  title: string; lab: number; line?: number; text: string; checked?: boolean; toggle?: () => void; children?: ReactNode
}) {
  const s = useStudio()
  return <section className={'shield ' + (checked ? 'on' : '') + (line === s.line ? ' selected' : '')}
    onFocus={() => s.setLine(line ?? 1)}>
    {toggle ? <Switch label={title} checked={!!checked} onChange={toggle} /> : <h3>{title}</h3>}
    <p>{text}</p>{children}
    <div className="row foot"><button className="tonal" onClick={() => s.watch(lab)}>Watch animation ▶</button>
      <button onClick={() => s.xray(line)}>X-Ray YAML</button></div>
  </section>
}

export function Protection() {
  const { yaml, rules, lang, shield, dot, quic, edit, region, t } = useStudio()
  const dns = mapping(yaml.data.dns)
  const skip = strings(mapping(yaml.data.sniffer)['skip-dst-address'])
  const tun = mapping(yaml.data.tun)
  const primary = Math.max(0, yaml.groups.findIndex(g => g.name === 'Fast_Nodes'))
  const filter = strings(dns['fake-ip-filter'])
  const policyKey = 'rule-set:geosite-' + region.id
  const policy = mapping(dns['nameserver-policy'])
  const firstIp = rules.findIndex(r => isGeoIp(r) || r.type === 'MATCH')
  return <div className="shields">
    <Setting title="No-Leak Shield" text={catalog.protection.noLeak[lang]} lab={3} checked={shield}
      line={findKeyLine(yaml, ['proxy-groups', primary, 'empty-fallback'])} toggle={() => edit('No-Leak Shield updated', source =>
        yaml.groups.reduce((next, group, i) => {
          if (strings(group.proxies).length && !group['include-all-proxies'] && !group['include-all'] &&
            !group['include-all-providers'] && !group.use) return next
          return setYamlValue(next, ['proxy-groups', i, 'empty-fallback'], shield ? 'COMPATIBLE' : 'REJECT')
        }, source))} />
    <Setting title="Block Foreign QUIC" lab={2} checked={quic >= 0} text={catalog.protection.blockQuic[lang]}
      line={quic >= 0 ? findRuleLine(yaml, quic) : findKeyLine(yaml, 'rules')}
      toggle={() => edit('QUIC policy updated', s => quic >= 0 ? deleteRule(s, quic) :
        insertRule(s, firstIp < 0 ? rules.length : firstIp, quicReject))} />
    <Setting title="Battery-Friendly DoT DNS" lab={1} checked={dot} text={catalog.protection.dotDns[lang]}
      line={findKeyLine(yaml, 'dns.nameserver')} toggle={() => edit('DNS transport updated', s =>
        setYamlValue(s, ['dns', 'nameserver'], dot ? ['https://dns.google/dns-query','https://cloudflare-dns.com/dns-query'] :
          ['tls://dns.google','tls://cloudflare-dns.com']))} />
    <Setting title="Protect Telegram MTProto" lab={4} checked={mtprotoNetworks.every(n => skip.includes(n))}
      text={catalog.protection.mtproto[lang]} line={findKeyLine(yaml, 'sniffer.skip-dst-address')}
      toggle={() => edit('Telegram exclusions updated', s => setYamlValue(s, ['sniffer','skip-dst-address'], toggleSet(skip, mtprotoNetworks)))} />
    <Setting title="TUN Stack & MTU" lab={0} text={catalog.tun.mtu[lang]} line={findKeyLine(yaml, 'tun.stack')}>
      <label>Stack<select value={String(tun.stack)} onChange={e => edit('TUN stack updated', s => setYamlValue(s, ['tun','stack'], e.target.value))}>
        {['mixed','system','gvisor'].map(v => <option key={v}>{v}</option>)}</select></label>
      <label>MTU<input key={String(tun.mtu)} type="number" min={576} max={65535} defaultValue={String(tun.mtu ?? '')}
        onBlur={e => { if (e.target.value && e.target.validity.valid) edit('MTU updated', s => setYamlValue(s, ['tun','mtu'], +e.target.value)) }} /></label>
    </Setting>
    <Setting title="Primary Group Strategy" lab={3} text={catalog['proxy-groups'].type[lang]} line={findKeyLine(yaml, ['proxy-groups',primary,'type'])}>
      <select aria-label="Primary Group Strategy" value={String(yaml.groups[primary]?.type)} disabled={!yaml.groups.length}
        onChange={e => edit('Group strategy updated', s => setYamlValue(s, ['proxy-groups',primary,'type'], e.target.value))}>
        {strategies.map(v => <option key={v}>{v}</option>)}</select>
    </Setting>
    <Setting title="Fake-IP Filter" lab={0} text={catalog.dns['fake-ip-filter'][lang]} line={findKeyLine(yaml, 'dns.fake-ip-filter')}>
      {Object.entries(filters).map(([name, group]) => <Switch key={name} label={name} checked={group.every(v => filter.includes(v))}
        onChange={() => edit('Fake-IP filter updated', s => setYamlValue(s, ['dns','fake-ip-filter'], toggleSet(filter, group)))} />)}
    </Setting>
    <Setting title="Split-DNS & Bootstrap" lab={5} text={t('Separate resolvers with spaces. Check diagnostics after changing bootstrap addresses.',
      'Разделяйте серверы пробелами. После изменения начальных адресов проверьте диагностику.')} line={findKeyLine(yaml,'dns.nameserver-policy')}>
      <form className="stack" key={JSON.stringify([policy, dns['default-nameserver']])} onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const servers = split(String(data.get('local') ?? ''))
        edit('DNS settings updated', s => {
          let next = setYamlValue(s, ['dns','default-nameserver'], split(String(data.get('bootstrap'))))
          if (region.id !== 'global') {
            for (const key of [policyKey, region.id === 'ru' ? '+.ru,+.su,+.xn--p1ai' : '+.' + region.id]) {
              const path = ['dns','nameserver-policy',key]
              next = servers.length ? setYamlValue(next, path, servers) : removeYamlKey(next, path)
            }
          }
          return next
        })
      }}>
        {region.id !== 'global' && <label>Local DNS<input name="local" defaultValue={strings(policy[policyKey]).join(' ')} /></label>}
        <label>Bootstrap<input required name="bootstrap" defaultValue={strings(dns['default-nameserver']).join(' ')} /></label>
        <button>Update DNS</button>
      </form>
    </Setting>
  </div>
}
