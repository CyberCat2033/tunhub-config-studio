import { useState } from 'react'
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Braces, Gamepad2, Globe2, GripVertical, Landmark, Magnet, Music2, ShieldBan, SlidersHorizontal, X } from 'lucide-react'
import { catalog } from '@/core/catalog'
import {
  addCustomRule, moveServiceToLane, removeCustomRule, reorderRule, type ServiceCard, type TargetLane,
} from '@/core/lanes'
import { curatedProviderPacks, toggleProviderPack } from '@/core/regions'
import { findRuleLine } from '@/core/yamlEngine'
import { lanes, laneNames, useStudio } from './studio'

const titles = { direct: 'Direct · Fast ISP', vpn: 'Smart VPN Chain', block: 'Block Shield' }
const icons = { banks: Landmark, games: Gamepad2, torrents: Magnet, tiktok: Music2, ads: ShieldBan, global: Globe2 }
const names = { games: 'Game & OS Downloads', torrents: 'Torrents (P2P)', tiktok: 'TikTok', ads: 'Ads & Trackers', global: 'Global catch-all' }
const samples = { games: 'steamcontent.com', torrents: 'example.org:6881', tiktok: 'tiktok.com', ads: 'doubleclick.net', global: 'youtube.com' }
const localNames: Record<string, string> = { ru: 'Russian Banks & Gov', cn: 'China Domestic Apps', ir: 'Iran Local Services' }

const laneCoordinates: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const offset = ({ ArrowRight: 1, ArrowLeft: -1, ArrowUp: -1, ArrowDown: 1 })[event.key]
  const rect = context.collisionRect
  if (!offset || !rect) return
  event.preventDefault()
  const index = lanes.indexOf(context.over?.id as TargetLane)
  const target = context.droppableRects.get(lanes[index + offset])
  if (target) return {
    x: currentCoordinates.x + target.left - rect.left + (target.width - rect.width) / 2,
    y: currentCoordinates.y + target.top - rect.top + (target.height - rect.height) / 2,
  }
}

function useDragSensors(coordinateGetter: KeyboardCoordinateGetter) {
  return useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter }))
}

function Lane({ lane, children }: { lane: TargetLane; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: lane })
  return <section ref={setNodeRef} className={'lane' + (isOver ? ' over' : '')} aria-label={titles[lane]}>
    <h3 className="lane-h"><span className={'ldot ' + lane} />{titles[lane]}</h3>
    {children}
  </section>
}

type Move = (card: ServiceCard, lane: TargetLane) => void
function Card({ card, move }: { card: ServiceCard; move: Move }) {
  const { region, xray, setLine, line, lang, t, edit } = useStudio()
  const { id, customRule, locked } = card
  const { attributes, listeners, transform, setNodeRef, isDragging } = useDraggable({ id, disabled: locked })
  const title = id === 'banks' ? localNames[region.id] ?? region.name : id in names ? names[id as keyof typeof names] :
    customRule?.value ?? 'Custom rule'
  const Icon = id in icons ? icons[id as keyof typeof icons] : SlidersHorizontal
  const explain = id === 'banks' ? ({ ru: 'Gosuslugi · Sber · Yandex', cn: 'Baidu · Bilibili · Alipay', ir: 'Digikala · Aparat · Shaparak' }[region.id] ?? '.' + region.id) :
    id === 'global' ? t('All unmatched sites and apps.', 'Все остальные сайты и приложения.') :
    id === 'ads' && card.active ? t('Known advertising and tracking domains.', 'Известные домены рекламы и аналитики.') :
    catalog.services[id in icons ? id as keyof typeof icons : 'custom'][lang]
  const selected = card.lines.includes(line)
  return <article ref={setNodeRef} aria-label={title} style={{ transform: CSS.Translate.toString(transform), zIndex: isDragging ? 5 : undefined }}
    className={'svc' + (selected ? ' sel' : '')} onClick={() => setLine(card.lines[0] ?? 1)} onFocus={() => setLine(card.lines[0] ?? 1)}>
    <div className="row">
      <span className="svc-ic"><Icon /></span><strong>{title}</strong>
      {!locked && <button className="grip end" id={id} {...listeners} {...attributes} aria-label={'Drag ' + title}><GripVertical /></button>}
      {locked && <small className="end">Default</small>}
    </div>
    <p>{explain}</p>
    {card.lane === 'mixed' && <small>Mixed routes</small>}
    <div className="row">
      {!locked && lanes.filter(lane => lane !== card.lane).map(lane =>
        <button key={lane} className={'hop ' + lane} aria-label={'Move ' + title + ' to ' + laneNames[lane]}
          onClick={() => move(card, lane)}>→ {laneNames[lane]}</button>)}
      {customRule && <button aria-label={'Remove ' + title} onClick={() =>
        edit('Rule removed', s => removeCustomRule(s, card.ruleIndices[0]))}><X /></button>}
      <button className="end" title="X-Ray YAML" aria-label={'Inspect ' + title + ' in X-Ray YAML'} onClick={() => xray(card.lines[0])}><Braces /></button>
    </div>
  </article>
}

export function Findings({ pipeline = false }: { pipeline?: boolean }) {
  const { findings, lang, edit, xray } = useStudio()
  const list = pipeline ? findings.filter(f => ['rule_shadowed','quic_after_geoip','missing_no_resolve_lan'].includes(f.code)) : findings
  return <div className="stack">
    {!list.length && <span className="safe">{pipeline ? 'No order hazards found' : 'No Studio findings'}</span>}
    {list.map(f => <div key={f.id} className="row finding">
      <button onClick={() => xray(f.line)}>Line {f.line}</button><span>{f[lang]}</span>
      {f.fix && <button className="tonal end" onClick={() => edit('Applied fix', f.fix!)}>Fix</button>}
    </div>)}
  </div>
}

function OrderRow({ index, raw }: { index: number; raw: string }) {
  const { yaml, xray } = useStudio()
  const { setNodeRef, attributes, listeners, transform, transition } = useSortable({ id: index + 1 })
  const line = findRuleLine(yaml, index)
  return <li className="row order" ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <button className="grip" {...attributes} {...listeners} aria-label={'Reorder rule ' + (index + 1)}><GripVertical /></button>
    <b>#{index + 1}</b><code>{raw}</code><button className="end" onClick={() => xray(line)}>Line {line}</button>
  </li>
}

function Pipeline() {
  const { rules, edit } = useStudio()
  const sensors = useDragSensors(sortableKeyboardCoordinates)
  const [open, setOpen] = useState(false)
  return <details className="panel" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Ordered Rule Pipeline · {rules.length}</summary>
    {open && <>
      <Findings pipeline />
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
        if (over) edit('Rule reordered', s => reorderRule(s, +active.id - 1, +over.id - 1))
      }}>
        <SortableContext items={rules.map((_, i) => i + 1)} strategy={verticalListSortingStrategy}>
          <ol>{rules.map((rule, i) => <OrderRow key={i} index={i} raw={rule.raw} />)}</ol>
        </SortableContext>
      </DndContext>
    </>}
  </details>
}

export function Lanes() {
  const { cards, region, rules, edit, setBurst, tick, navigate } = useStudio()
  const [input, setInput] = useState('')
  const [lane, setLane] = useState<TargetLane>('vpn')
  const sensors = useDragSensors(laneCoordinates)
  const move: Move = (card, to) => {
    if (card.locked || to === card.lane) return
    if (edit('Moved to ' + laneNames[to], s => moveServiceToLane(s, card.id, to))) {
      tick(0)
      const sample = card.id === 'banks' ? region.probes[0] : samples[card.id as keyof typeof samples]
      setBurst(sample ? [sample] : [])
    }
  }
  function add(host: string) {
    if (edit('Added to ' + laneNames[lane], s => addCustomRule(s, host, lane))) setInput('')
  }
  return <div className="stack">
    <DndContext collisionDetection={args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)} sensors={sensors} onDragEnd={({ active, over }) => {
      const card = cards.find(c => c.id === active.id)
      if (card && over) move(card, over.id as TargetLane)
    }}>
      <div className="lanes">{lanes.map(lane => <Lane key={lane} lane={lane}>
        {cards.filter(c => c.active && (c.lane === lane || c.lane === 'mixed' && lane === 'vpn')).map(card =>
          <Card key={card.id} card={card} move={move} />)}
        {lane === 'block' && !cards.find(c => c.id === 'ads')?.active &&
          <button className="enable-ads" onClick={() => edit('Ad blocking enabled', s => moveServiceToLane(s, 'ads', 'block'))}>
            <ShieldBan /> + Block Ads &amp; Trackers</button>}
        {lane === 'block' && <button onClick={() => navigate(2)}>Protection &amp; Speed →</button>}
      </Lane>)}</div>
    </DndContext>
    <form className="add-strip" onSubmit={e => { e.preventDefault(); add(input) }}>
      <input aria-label="Add site / IP / port" placeholder="Site, IP, CIDR or udp:443" value={input} onChange={e => setInput(e.target.value)} />
      <select aria-label="New rule lane" value={lane} onChange={e => setLane(e.target.value as TargetLane)}>
        {lanes.map(id => <option key={id} value={id}>{laneNames[id]}</option>)}
      </select>
      <button className="tonal">+ Add site / IP / port</button>
      {['discord.com', 'chatgpt.com', 't.me', 'github.com'].map(host => <button key={host} type="button" onClick={() => add(host)}>+ {host}</button>)}
    </form>
    <div className="row"><strong>Curated .mrs Packs</strong>
      {curatedProviderPacks.map(pack => {
        const active = rules.some(r => r.type === 'RULE-SET' && r.value === pack.id)
        return <button key={pack.id} aria-pressed={active} onClick={() =>
          edit(pack.name + (active ? ' disabled' : ' enabled'), s => toggleProviderPack(s, pack.id, !active))}>{pack.name}</button>
      })}
    </div>
    <Pipeline />
  </div>
}
