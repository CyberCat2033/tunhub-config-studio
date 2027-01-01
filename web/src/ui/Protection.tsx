import { catalog } from '@/core/catalog'
import { isGeoIp, quicReject } from '@/core/rules'
import { mtprotoNetworks } from '@/core/services'
import { deleteRule, findKeyLine, findRuleLine, insertRule, mapping, removeYamlKey, setYamlValue, strings } from '@/core/yamlEngine'
import { Select, Switch } from './controls'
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

function ToggleRow({ title, desc, checked, onChange, lab, line, warn, badge }: {
  title: string; desc: string; checked: boolean; onChange: () => void
  lab: number; line?: number; warn?: boolean; badge?: string
}) {
  const s = useStudio()
  return <div className={'setting-row' + (warn ? ' warn-row' : '') + (line && line === s.line ? ' is-sel' : '')}
    onClick={e => { if (!(e.target instanceof Element && e.target.closest('button,input,select'))) s.selectLine(line) }}>
    <div className="setting-info">
      <div className="setting-name">
        <span>{title}</span>
        {badge && <span className="pill amber">{badge}</span>}
      </div>
      <div className="setting-desc">{desc}</div>
    </div>
    <div className="setting-ctrl">
      <button type="button" className="btn-subtle tiny-btn" onClick={() => s.setModal({ lab })}>Why?</button>
      {line && <button type="button" className="line-btn" onClick={() => s.inspectLine(line, 'yaml')}>L{line}</button>}
      <Switch label={title} checked={checked} onChange={onChange} hideLabel />
    </div>
  </div>
}

export function Protection() {
  const { yaml, rules, lang, shield, dot, quic, edit, region, t, setModal, inspectLine, setSection } = useStudio()
  const dns = mapping(yaml.data.dns)
  const skip = strings(mapping(yaml.data.sniffer)['skip-dst-address'])
  const tun = mapping(yaml.data.tun)
  const primary = Math.max(0, yaml.groups.findIndex(g => g.name === 'Fast_Nodes'))
  const filter = strings(dns['fake-ip-filter'])
  const policyKey = 'rule-set:geosite-' + region.id
  const policy = mapping(dns['nameserver-policy'])
  const firstIp = rules.findIndex(r => isGeoIp(r) || r.type === 'MATCH')

  const noLeakLine = findKeyLine(yaml, ['proxy-groups', primary, 'empty-fallback'])
  const quicLine = quic >= 0 ? findRuleLine(yaml, quic) : findKeyLine(yaml, 'rules')
  const dnsLine = findKeyLine(yaml, 'dns.nameserver')
  const mtprotoLine = findKeyLine(yaml, 'sniffer.skip-dst-address')
  const tunLine = findKeyLine(yaml, 'tun.stack')
  const fakeIpLine = findKeyLine(yaml, 'dns.fake-ip-filter')
  const policyLine = findKeyLine(yaml, 'dns.nameserver-policy')

  function setDnsTransport(wantDot: boolean) {
    if (wantDot === dot) return
    edit('DNS transport updated', s => setYamlValue(s, ['dns', 'nameserver'],
      wantDot ? ['tls://dns.google', 'tls://cloudflare-dns.com'] : ['https://dns.google/dns-query', 'https://cloudflare-dns.com/dns-query']))
  }

  return <div className="stack">
    <section className="settings-group" aria-label="Protection policy">
      <div className="settings-group-head">
        <span>Protection</span>
        <span className="muted">Leak prevention &amp; protocol guards</span>
      </div>
      <ToggleRow
        title="Block traffic when proxy pools are empty"
        desc={catalog.protection.noLeak[lang]}
        checked={shield}
        warn={!shield}
        badge={!shield ? 'Leak Risk' : undefined}
        lab={3}
        line={noLeakLine}
        onChange={() => edit('Empty-pool leak policy updated', source =>
          yaml.groups.reduce((next, group, i) => {
            if (strings(group.proxies).length && !group['include-all-proxies'] && !group['include-all'] &&
              !group['include-all-providers'] && !group.use) return next
            return setYamlValue(next, ['proxy-groups', i, 'empty-fallback'], shield ? 'COMPATIBLE' : 'REJECT')
          }, source))}
      />
      <ToggleRow
        title="Block UDP/443 (QUIC)"
        desc={catalog.protection.blockQuic[lang]}
        checked={quic >= 0}
        lab={2}
        line={quicLine}
        onChange={() => edit('UDP/443 (QUIC) policy updated', s => quic >= 0 ? deleteRule(s, quic) :
          insertRule(s, firstIp < 0 ? rules.length : firstIp, quicReject))}
      />
      <ToggleRow
        title="Exclude Telegram from TLS sniffing"
        desc={catalog.protection.mtproto[lang]}
        checked={mtprotoNetworks.every(n => skip.includes(n))}
        lab={4}
        line={mtprotoLine}
        onChange={() => edit('Telegram sniffer exclusions updated', s =>
          setYamlValue(s, ['sniffer', 'skip-dst-address'], toggleSet(skip, mtprotoNetworks)))}
      />
    </section>

    <div className="two-col">
      <section className="settings-group" aria-label="DNS configuration">
        <div className="settings-group-head">
          <span>DNS</span>
          {dnsLine && <button type="button" className="line-btn" onClick={() => inspectLine(dnsLine, 'yaml')}>L{dnsLine}</button>}
        </div>
        <div className="setting-row">
          <div className="setting-info">
            <div className="setting-name">DNS transport</div>
            <div className="setting-desc">{catalog.protection.dotDns[lang]}</div>
          </div>
          <div className="setting-ctrl">
            <button type="button" className="btn-subtle tiny-btn" onClick={() => setModal({ lab: 1 })}>Why?</button>
            <div className="seg" role="group" aria-label="DNS transport">
              <button type="button" className={dot ? 'is-active' : ''} aria-pressed={dot} onClick={() => setDnsTransport(true)}>DoT</button>
              <button type="button" className={!dot ? 'is-active' : ''} aria-pressed={!dot} onClick={() => setDnsTransport(false)}>DoH</button>
            </div>
          </div>
        </div>
        <div className="card-inner">
          <div className="row">
            <strong>Split-DNS &amp; Bootstrap</strong>
            <button type="button" className="btn-subtle tiny-btn end" onClick={() => setModal({ lab: 5 })}>Why?</button>
            {policyLine && <button type="button" className="line-btn" onClick={() => inspectLine(policyLine, 'yaml')}>L{policyLine}</button>}
          </div>
          <p className="muted">{t(
            'Separate resolvers with spaces. Check Diagnostics after changing bootstrap addresses.',
            'Разделяйте серверы пробелами. После изменения начальных адресов проверьте диагностику.',
          )}</p>
          <form className="stack-sm" key={JSON.stringify([policy, dns['default-nameserver']])} onSubmit={e => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const servers = split(String(data.get('local') ?? ''))
            edit('DNS settings updated', s => {
              let next = setYamlValue(s, ['dns', 'default-nameserver'], split(String(data.get('bootstrap'))))
              if (region.id !== 'global') {
                for (const key of [policyKey, region.id === 'ru' ? '+.ru,+.su,+.xn--p1ai' : '+.' + region.id]) {
                  const path = ['dns', 'nameserver-policy', key]
                  next = servers.length ? setYamlValue(next, path, servers) : removeYamlKey(next, path)
                }
              }
              return next
            })
          }}>
            {region.id !== 'global' && <label className="field">Local DNS ({region.id.toUpperCase()})
              <input name="local" defaultValue={strings(policy[policyKey]).join(' ')} /></label>}
            <label className="field">Bootstrap DNS
              <input required name="bootstrap" defaultValue={strings(dns['default-nameserver']).join(' ')} /></label>
            <div className="row"><button type="submit" className="btn-tonal">Update DNS</button></div>
          </form>
        </div>
      </section>

      <div className="stack">
        <section className="card-clean" aria-label="TUN and Network">
          <div className="row">
            <strong>TUN &amp; Network</strong>
            {tunLine && <button type="button" className="line-btn end" onClick={() => inspectLine(tunLine, 'yaml')}>L{tunLine}</button>}
          </div>
          <p className="muted">{catalog.tun.mtu[lang]}</p>
          <div className="field-grid">
            <div className="field">
              <span>TUN Stack</span>
              <Select aria-label="TUN Stack" value={String(tun.stack)} options={['mixed', 'system', 'gvisor']}
                onChange={val => edit('TUN stack updated', s => setYamlValue(s, ['tun', 'stack'], val))} />
            </div>
            <label className="field">MTU
              <input key={String(tun.mtu)} type="number" min={576} max={65535} defaultValue={String(tun.mtu ?? '')}
                onBlur={e => { if (e.target.value && e.target.validity.valid) edit('MTU updated', s => setYamlValue(s, ['tun', 'mtu'], +e.target.value)) }} />
            </label>
          </div>
        </section>

        <section className="card-clean" aria-label="Fake-IP Filter">
          <div className="row">
            <strong>Fake-IP Filter Exclusions</strong>
            <button type="button" className="btn-subtle tiny-btn end" onClick={() => setModal({ lab: 0 })}>Why?</button>
            {fakeIpLine && <button type="button" className="line-btn" onClick={() => inspectLine(fakeIpLine, 'yaml')}>L{fakeIpLine}</button>}
          </div>
          <p className="muted">{catalog.dns['fake-ip-filter'][lang]}</p>
          <div className="row">
            {Object.entries(filters).map(([name, group]) => {
              const active = group.every(v => filter.includes(v))
              return <button key={name} type="button" className={'btn-subtle' + (active ? ' is-active' : '')}
                aria-pressed={active} onClick={() => edit('Fake-IP filter updated', s =>
                  setYamlValue(s, ['dns', 'fake-ip-filter'], toggleSet(filter, group)))}>
                <span className={'dot ' + (active ? 'sage' : 'faint')} />{name}
              </button>
            })}
          </div>
        </section>

        <div className="hint-strip row">
          <span className="muted">{t('Proxy group strategies live in Proxy Groups.', 'Стратегии выбора узлов находятся в Proxy Groups.')}</span>
          <button type="button" className="btn-subtle end" onClick={() => setSection('groups')}>Open Proxy Groups →</button>
        </div>
      </div>
    </div>
  </div>
}
