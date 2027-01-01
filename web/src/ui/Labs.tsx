import { useState } from 'react'
import { Play, RotateCcw } from 'lucide-react'
import { catalog } from '@/core/catalog'
import { Modal } from './controls'
import { useStudio } from './studio'

const topics = [
  ['Fake-IP vs Real DNS', 'Hotel Wi-Fi', 'fakeip'],
  ['DoT vs DoH', '30s battery timeline', 'dot'],
  ['QUIC UDP/443 Order', 'Before vs after GeoIP', 'quic'],
  ['Failover & Empty-Pool Shield', 'Empty vs offline', 'noleak'],
  ['Sniffer & Telegram MTProto', 'TLS inspection', 'mtproto'],
  ['GFW / DPI DNS Poisoning', 'Split-DNS + DoT', 'gfw'],
] as const

function Timeline({ compare }: { compare: boolean }) {
  const { t } = useStudio()
  return <>
    {[0, 1, 2, 3].map(i => <g key={i} transform={'translate(' + (88 + i * 174) + ',0)'}>
      <path d="M0 44V190" stroke="var(--hairline-strong)" strokeDasharray="4 4" />
      <text className="hw-s" y="210" textAnchor="middle">{i * 10}s</text>
    </g>)}
    <text className="hw-t" x="28" y="84">DoT</text>
    <text className="hw-t" x="28" y="164">DoH</text>
    <path d="M88 80H610" stroke="var(--sage)" className="draw" />
    <path d="M88 160H580l10 -42 10 62 10 -20" stroke="var(--amber)" className="draw" opacity={compare ? 1 : .35} />
    <text x="110" y="64" className="hw-s">{t('Idle connection (port 853)', 'Соединение простаивает (порт 853)')}</text>
    <text x="110" y="144" className="hw-s">{t('Possible HTTP/2 PING → radio wake-up', 'Возможный HTTP/2 PING → пробуждение модема')}</text>
    {compare && <circle className="pulse" cx="590" cy="118" r="7" fill="var(--amber)" />}
  </>
}

function Experiment({ lab, compare, hotel }: { lab: number; compare: boolean; hotel: boolean }) {
  const { t, reduced } = useStudio()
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
    ? 'M78 115H252Q339 192 426 115H600'
    : lab === 3 && !compare ? 'M78 115H426' : 'M78 115H600'
  const detour = lab === 0 && (hotel || compare) || lab === 2 && compare
  return <svg viewBox="0 0 680 230" className="hw-svg" aria-label={topics[lab][0]}>
    {lab === 1 ? <Timeline compare={compare} /> : <>
      {lab === 5 && !compare && <g>
        <path d="M252 143Q252 194 436 194" className="hw-wire direct hot" />
        <text className="hw-s" x="444" y="198">{t('Local DNS for local apps', 'Местный DNS для приложений')}</text>
      </g>}
      {detour && <text className="hw-s" x="339" y="176" textAnchor="middle">{t('extra DNS round-trip', 'лишний DNS-запрос')}</text>}
      {lab === 3 && <path d="M494 115H532" className="hw-wire block hot" />}
      <path d={path} className="draw" stroke={color} />
      {!reduced && <circle r="5.5" fill={color}>
        <animateMotion dur="2.4s" path={path} fill="freeze" />
      </circle>}
      {labels.map((label, i) => <g key={i} transform={'translate(' + (78 + 174 * i) + ',115)'}>
        {/* Keep node fill 100% opaque from frame 0 so wires and moving packets never bleed through. */}
        <rect className={'hw-node ' + (i === 3 ? compare && lab > 1 ? 'block' : 'direct' : '')} x="-68" y="-28" rx="12" width="136" height="56" />
        <g className="lab-node" style={{ animationDelay: reduced ? '0s' : i * .45 + 's' }}>
          <text className="hw-t" y="5" textAnchor="middle">{label}</text>
          <text className="hw-s" y="-40" textAnchor="middle">0{i + 1}</text>
        </g>
      </g>)}
    </>}
  </svg>
}

function topicCopy(lab: number, lang: 'en' | 'ru', t: (en: string, ru: string) => string) {
  const [, , key] = topics[lab]
  const summary = key === 'gfw' ? t(
    'A network can substitute an answer to a plaintext DNS query. Split DNS keeps local names with the local resolver. DoT protects foreign lookups in transit, but a firewall may block it.',
    'Сеть может подменить ответ открытого DNS. Местные имена остаются у местного резолвера. DoT защищает зарубежные запросы при передаче, но сеть может его блокировать.',
  ) : catalog.explainers[key][lang]
  const captions = [
    (compare: boolean, hotel: boolean) => hotel
      ? t('The hotel portal is excluded from Fake-IP so the sign-in page gets a real address.', 'Портал отеля в исключениях и получает настоящий адрес для входа.')
      : compare ? t('The app waits for the resolver to return a real IP.', 'Приложение ждёт настоящий адрес от DNS.')
        : t('The virtual answer lets the app start before remote resolution.', 'Виртуальный адрес позволяет начать до ответа DNS.'),
    (compare: boolean) => compare
      ? t('Illustrative 30s HTTP/2 keepalive. Timing depends on the client and connection.', 'Пример PING через 30 с. Период зависит от клиента и соединения.')
      : t('DoT avoids HTTP/2 PING frames. Actual battery use depends on your device.', 'У DoT нет PING-кадров HTTP/2. Расход заряда зависит от устройства.'),
    (compare: boolean) => compare
      ? t('GeoIP may need a DNS lookup before the rejection.', 'До блокировки GeoIP может запросить IP у DNS.')
      : t('Rejecting first avoids that lookup.', 'Сначала блокируем UDP и пропускаем запрос.'),
    (compare: boolean) => compare
      ? t('Without a reserve, COMPATIBLE can send the connection to the ISP.', 'Без резерва COMPATIBLE может направить соединение через провайдера.')
      : t('An empty pool rejects. A healthy reserve can still serve the parent group.', 'Пустая группа блокирует запрос. Родительская группа может перейти на живой резерв.'),
    (compare: boolean) => compare
      ? t('A TLS parser can stall while waiting for a handshake.', 'Анализатор TLS может задержать соединение в ожидании рукопожатия.')
      : t('Skip Telegram ranges and let MTProto pass through.', 'Исключения Telegram пропускают MTProto без анализа.'),
    (compare: boolean) => compare
      ? t('A forged answer can lead the app to a different host.', 'Поддельный ответ может перенаправить приложение на другой сервер.')
      : t('Separate resolvers keep domestic lookups local.', 'Раздельный DNS обслуживает местные запросы внутри региона.'),
  ][lab]
  return { summary, captions }
}

export function QuickLabModal({ index }: { index: number }) {
  const { lang, t, watch } = useStudio()
  const [compare, setCompare] = useState(false)
  const [title, sub] = topics[index] ?? topics[0]
  const { summary, captions } = topicCopy(index, lang, t)

  return <Modal title={title} subtitle={sub}>
    <p className="muted">{summary}</p>
    <div className="exp-anim-box">
      <Experiment key={index + '-' + compare} lab={index} compare={compare} hotel={false} />
    </div>
    <div role="status" className="hint-strip">{captions(compare, false)}</div>
    <div className="row">
      <button type="button" className="btn-tonal" aria-pressed={compare} onClick={() => setCompare(v => !v)}>
        {compare ? <><RotateCcw />Restore healthy flow</> : 'Try breaking it / compare'}
      </button>
      <button type="button" className="btn-subtle end" onClick={() => watch(index)}>Open Animated Guides →</button>
    </div>
  </Modal>
}

export function Labs() {
  const { t, lang, lab, setLab, setSection } = useStudio()
  const [compare, setCompare] = useState(false)
  const [hotel, setHotel] = useState(false)
  const [play, setPlay] = useState(0)
  const [title] = topics[lab]
  const { summary, captions } = topicCopy(lab, lang, t)

  return <div className="explainer-grid">
    <div className="card-clean exp-nav">
      {topics.map(([name, sub], i) => <button key={name} type="button"
        className={'exp-tab' + (i === lab ? ' is-active' : '')} aria-pressed={i === lab}
        onClick={() => { setLab(i); setCompare(false); setHotel(false); setPlay(p => p + 1) }}>
        <strong>{name}</strong>
        <span>{sub}</span>
      </button>)}
    </div>
    <div className="card-clean">
      <div className="row">
        <h3>{title}</h3>
        <button type="button" className="btn-subtle end" onClick={() => setPlay(p => p + 1)}><Play />Replay</button>
      </div>
      <p className="muted">{summary}</p>
      <div className="exp-anim-box">
        <Experiment key={[lab, compare, hotel, play].join('-')} lab={lab} compare={compare} hotel={hotel} />
      </div>
      <div className="row">
        <button type="button" className="btn-tonal" aria-pressed={compare} onClick={() => { setCompare(v => !v); setHotel(false) }}>
          {compare ? <><RotateCcw />Restore example</> : 'Try breaking it / compare'}
        </button>
        {!lab && <button type="button" className={'btn-subtle' + (hotel ? ' is-active' : '')} aria-pressed={hotel}
          onClick={() => setHotel(v => !v)}>Hotel Wi-Fi · fake-ip-filter</button>}
        <button type="button" className="btn-subtle end" onClick={() => setSection('protection')}>Edit Protection →</button>
      </div>
      <div role="status" className="hint-strip">{captions(compare, hotel)}</div>
      <small className="muted">{t('These examples leave your settings unchanged.', 'Примеры не меняют ваши настройки.')}</small>
    </div>
  </div>
}
