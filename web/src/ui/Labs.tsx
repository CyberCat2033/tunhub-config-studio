import { useState } from 'react'
import { Play, RotateCcw } from 'lucide-react'
import { catalog } from '@/core/catalog'
import { useStudio } from './studio'

const topics = [
  ['Fake-IP vs Real DNS', 'Hotel Wi-Fi', 'fakeip'],
  ['DoT vs DoH', '30s battery timeline', 'dot'],
  ['QUIC UDP/443 Order', 'Before vs after GeoIP', 'quic'],
  ['Failover & No-Leak Shield', 'Empty vs offline', 'noleak'],
  ['Sniffer & Telegram MTProto', 'TLS inspection', 'mtproto'],
  ['GFW / DPI DNS Poisoning', 'Split-DNS + DoT', 'gfw'],
] as const

function Timeline({ compare }: { compare: boolean }) {
  const { t } = useStudio()
  return <>
    {[0, 1, 2, 3].map(i => <g key={i} transform={'translate(' + (88 + i * 174) + ',0)'}>
      <path d="M0 50V195" stroke="var(--ov)" strokeDasharray="4 4" />
      <text className="stitle" y="215" textAnchor="middle">{i * 10}s</text>
    </g>)}
    <text className="stitle" x="30" y="86">DoT</text>
    <text className="stitle" x="30" y="166">DoH</text>
    <path d="M88 82H610" stroke="var(--sage)" className="draw" />
    <path d="M88 162H580l10 -42 10 62 10 -20" stroke="var(--amber)" className="draw" opacity={compare ? 1 : .35} />
    <text x="110" y="65" className="stitle">{t('Idle connection', 'Соединение простаивает')}</text>
    <text x="110" y="145" className="stitle">{t('Possible keepalive → radio wake-up', 'Возможный PING → пробуждение модема')}</text>
    {compare && <circle className="pulse" cx="590" cy="120" r="8" fill="var(--amber)" />}
  </>
}

function Experiment({ compare, hotel }: { compare: boolean; hotel: boolean }) {
  const { lab, t, reduced } = useStudio()
  const labels = [
    [hotel ? 'Hotel Wi-Fi' : 'Browser', compare || hotel ? 'Real DNS' : 'Fake-IP', compare || hotel ? 'Resolver' : '198.18.0.2', hotel ? 'Sign in' : 'Connect'],
    [],
    ['UDP · 443', compare ? 'GeoIP' : 'Reject UDP', compare ? 'DNS lookup' : 'Retry TCP', compare ? 'Late reject' : 'Smart VPN'],
    ['Empty pool', 'No reserve', compare ? 'COMPATIBLE' : 'REJECT', compare ? 'Direct · ISP' : 'Blocked'],
    ['Telegram', 'MTProto', compare ? 'TLS sniffer' : 'Skip range', compare ? 'Timeout' : 'Chat'],
    ['Foreign site', compare ? 'Plain DNS' : 'Split DNS', compare ? 'Forged IP' : 'DoT', compare ? 'Wrong host' : 'Smart VPN'],
  ][lab]
  const color = compare && lab > 1 ? 'var(--coral)' : 'var(--sage)'
  const path = lab === 0 && (hotel || compare) || lab === 2 && compare
    ? 'M78 115H222Q250 115 320 50T440 115H600'
    : lab === 3 && !compare ? 'M78 115H438' : 'M78 115H600'
  return <svg viewBox="0 0 680 240" className="svg-stage" aria-label={topics[lab][0]}>
    {lab === 1 ? <Timeline compare={compare} /> : <>
      {lab === 5 && <g><path d="M245 136Q245 197 436 197" className="wire direct" />
        <text className="stitle" x="442" y="201">{t('Local DNS for local apps', 'Местный DNS для приложений')}</text>
      </g>}
      {lab === 3 && <path d="M438 115H610" className="wire block" />}
      <path d={path} className="draw" stroke={color} />
      {labels.map((label, i) => <g key={i} className="lab-node" style={{ animationDelay: reduced ? '0s' : i * .55 + 's' }}
        transform={'translate(' + (78 + 174 * i) + ',115)'}>
        <rect className={'sbox ' + (i === 3 ? compare && lab > 1 ? 'block' : 'direct' : '')} x="-69" y="-30" rx="18" width="138" height="60" />
        <text className="stitle" y="5" textAnchor="middle">{label}</text>
        <text className="scode" y="-45" textAnchor="middle">0{i + 1}</text>
      </g>)}
      <circle transform="translate(0 -17)" r="6" fill={color} cx={reduced ? 600 : 0} cy={reduced ? 115 : 0} opacity={reduced ? 0 : 1}>
        {!reduced && <animateMotion dur="2.6s" path={path} fill="freeze" />}
      </circle>
    </>}
  </svg>
}

export function Labs() {
  const { t, lang, lab, watch, tick, navigate } = useStudio()
  const [compare, setCompare] = useState(false)
  const [hotel, setHotel] = useState(false)
  const [play, setPlay] = useState(0)
  const [title, , key] = topics[lab]
  const summary = key === 'gfw' ? t(
    'A network can substitute an answer to a plaintext DNS query. Split DNS keeps local names with the local resolver. DoT protects foreign lookups in transit, but a firewall may block it.',
    'Сеть может подменить ответ открытого DNS. Местные имена остаются у местного резолвера. DoT защищает зарубежные запросы при передаче, но сеть может его блокировать.') :
    catalog.explainers[key][lang]
  const captions = [
    hotel ? t('The hotel portal is excluded from Fake-IP so the sign-in page gets a real address.', 'Портал отеля в исключениях и получает настоящий адрес для входа.') :
      compare ? t('The app waits for the resolver to return a real IP.', 'Приложение ждёт настоящий адрес от DNS.') :
        t('The virtual answer lets the app start before remote resolution.', 'Виртуальный адрес позволяет начать до ответа DNS.'),
    compare ? t('Illustrative 30s HTTP/2 keepalive. Timing depends on the client and connection.', 'Пример PING через 30 с. Период зависит от клиента и соединения.') :
      t('DoT avoids HTTP/2 PING frames. Actual battery use depends on your device.', 'У DoT нет PING-кадров HTTP/2. Расход заряда зависит от устройства.'),
    compare ? t('GeoIP may need a DNS lookup before the rejection.', 'До блокировки GeoIP может запросить IP у DNS.') :
      t('Rejecting first avoids that lookup.', 'Сначала блокируем UDP и пропускаем запрос.'),
    compare ? t('Without a reserve, COMPATIBLE can send the connection to the ISP.', 'Без резерва COMPATIBLE может направить соединение через провайдера.') :
      t('An empty pool rejects. A healthy reserve can still serve the parent group.', 'Пустая группа блокирует запрос. Родительская группа может перейти на живой резерв.'),
    compare ? t('A TLS parser can stall while waiting for a handshake.', 'Анализатор TLS может задержать соединение в ожидании рукопожатия.') :
      t('Skip Telegram ranges and let MTProto pass through.', 'Исключения Telegram пропускают MTProto без анализа.'),
    compare ? t('A forged answer can lead the app to a different host.', 'Поддельный ответ может перенаправить приложение на другой сервер.') :
      t('Separate resolvers keep domestic lookups local.', 'Раздельный DNS обслуживает местные запросы внутри региона.'),
  ]
  return <div className="explainer-grid">
    <div className="exp-nav">{topics.map(([name, sub], i) => <button key={name}
      className={'exp-tab' + (i === lab ? ' active' : '')} aria-pressed={i === lab}
      onClick={() => { watch(i); setCompare(false); setHotel(false); setPlay(play + 1) }}>
      <strong>{name}</strong><small>{sub}</small>
    </button>)}</div>
    <div className="exp-stage">
      <div className="row"><h2>{title}</h2><button className="end" onClick={() => { tick(3); setPlay(play + 1) }}><Play />Replay</button></div>
      <p>{summary}</p>
      <div className="exp-anim-box"><Experiment key={[lab, compare, hotel, play].join('-')} compare={compare} hotel={hotel} /></div>
      <div className="row">
        <button className="tonal" aria-pressed={compare} onClick={() => { setCompare(!compare); setHotel(false) }}>
          {compare ? <><RotateCcw /> Restore example</> : 'Try breaking it / compare'}
        </button>
        {!lab && <button aria-pressed={hotel} onClick={() => setHotel(!hotel)}>Hotel Wi-Fi · fake-ip-filter</button>}
        <button className="end" onClick={() => navigate(2)}>Edit Protection</button>
      </div>
      <div role="status" className="exp-card">{captions[lab]}</div>
      <small>{t('These examples leave your settings unchanged.', 'Примеры не меняют ваши настройки.')}</small>
    </div>
  </div>
}
