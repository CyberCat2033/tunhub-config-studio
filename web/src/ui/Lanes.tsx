import { useState } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, rectIntersection,
  useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, GripVertical, ShieldBan, Trash2, X } from 'lucide-react'
import { catalog } from '@/core/catalog'
import {
  addCustomRule, laneOf, moveServiceToLane, removeCustomRule, reorderRule, type ServiceCard, type TargetLane,
} from '@/core/lanes'
import { curatedProviderPacks, toggleProviderPack, vpnTarget } from '@/core/regions'
import { deleteRule, deleteRules, findRuleLine, removeRuleProvider, updateRuleTarget } from '@/core/yamlEngine'
import { Select } from './controls'
import { lanes, laneNames, useStudio } from './studio'

const titles = { direct: 'Direct · ISP', vpn: 'Smart VPN', block: 'Block' }
const dots = { direct: 'sage', vpn: 'rose', block: 'coral' }
const names = { games: 'Game & OS Downloads', torrents: 'Torrents (P2P)', tiktok: 'TikTok', ads: 'Ads & Trackers', global: 'Unmatched traffic' }
const localNames: Record<string, string> = { ru: 'Russian Banks & Gov', cn: 'China Domestic Apps', ir: 'Iran Local Services' }

// Allow dragging anywhere on a card while keeping nested controls clickable.
class SmartPointerSensor extends PointerSensor {
  static activators = [{
    eventName: 'onPointerDown' as const,
    handler: ({ nativeEvent: event }: { nativeEvent: PointerEvent }) => {
      if (event.button !== 0) return false
      const target = event.target as HTMLElement | null
      if (!target) return true
      return !target.closest('button:not(.grip), input, textarea, select, [role="combobox"], [role="listbox"], a')
    },
  }]
}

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

const laneCollision: CollisionDetection = args => {
  if (!args.pointerCoordinates) return closestCenter(args)
  const hit = pointerWithin(args)
  return hit.length ? hit : rectIntersection(args)
}

function useDragSensors(coordinateGetter: KeyboardCoordinateGetter) {
  return useSensors(
    useSensor(SmartPointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  )
}

function cardTitle(card: ServiceCard, region: { id: string; name: string }) {
  const { id, customRule } = card
  if (id === 'banks') return localNames[region.id] ?? region.name
  if (id in names) return names[id as keyof typeof names]
  const curated = customRule?.type === 'RULE-SET' && curatedProviderPacks.find(p => p.id === customRule.value)
  return curated ? curated.name : (customRule?.value ?? 'Custom rule')
}

function Lane({ lane, count, children }: { lane: TargetLane; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: lane })
  return <section ref={setNodeRef} className={'lane-col' + (isOver ? ' over' : '')} aria-label={titles[lane]}>
    <div className="lane-head">
      <span className={'dot ' + dots[lane]} />
      <h3>{titles[lane]}</h3>
      <span className="lane-cnt">{count}</span>
    </div>
    {children}
  </section>
}

type Move = (card: ServiceCard, lane: TargetLane) => void

function Card({ card, move, remove }: { card: ServiceCard; move: Move; remove: (card: ServiceCard) => void }) {
  const { region, inspectLine, selectLine, line, lang, t } = useStudio()
  const { id, locked } = card
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled: locked })
  const title = cardTitle(card, region)
  const explain = id === 'banks'
    ? ({ ru: 'Gosuslugi · Sber · Yandex', cn: 'Baidu · Bilibili · Alipay', ir: 'Digikala · Aparat · Shaparak' }[region.id] ?? '.' + region.id)
    : id === 'ads' && card.active
      ? t('Known advertising and tracking domains.', 'Известные домены рекламы и аналитики.')
      : catalog.services[(id in names ? id : 'custom') as keyof typeof catalog.services][lang]
  const selected = card.lines.includes(line)
  const firstLine = card.lines[0]
  const count = card.ruleIndices.length

  return <article ref={setNodeRef} aria-label={title} {...(!locked ? listeners : {})}
    className={'svc-card' + (selected ? ' is-sel' : '') + (isDragging ? ' is-dragging' : '') + (!locked ? ' draggable' : '')}
    onClick={e => { if (!(e.target instanceof Element && e.target.closest('select,button,[role="combobox"]'))) selectLine(firstLine) }}>
    <div className="svc-top">
      {!locked && <button type="button" className="grip" id={id} {...attributes} aria-label={'Drag ' + title}><GripVertical /></button>}
      <strong className="svc-title">{title}</strong>
      <span className="pill">{count} {count === 1 ? 'rule' : 'rules'}</span>
      {!locked && <button type="button" className="btn-icon tiny btn-danger-icon" aria-label={'Remove ' + title}
        title={'Remove ' + title} onClick={() => remove(card)}><X /></button>}
    </div>
    <p className="svc-desc">{explain}</p>
    {card.lane === 'mixed' && <span className="pill amber">Mixed destinations ({card.targets.join(' / ')})</span>}
    <div className="svc-foot">
      {!locked && <Select className="lane-select" aria-label={'Destination for ' + title}
        value={card.lane === 'mixed' ? 'vpn' : card.lane}
        options={lanes.map(l => ({ value: l, label: laneNames[l] }))}
        onChange={val => move(card, val as TargetLane)} />}
      {firstLine && <button type="button" className="line-btn end" title="Inspect in YAML"
        aria-label={'Inspect ' + title + ' in YAML'}
        onClick={() => inspectLine(firstLine, 'yaml')}>L{firstLine}</button>}
    </div>
  </article>
}

export function Findings({ pipeline = false }: { pipeline?: boolean }) {
  const { findings, lang, edit, inspectLine } = useStudio()
  const list = pipeline ? findings.filter(f => ['rule_shadowed', 'quic_after_geoip', 'missing_no_resolve_lan'].includes(f.code)) : findings
  if (!list.length) return <div className="setting-row"><span className="dot sage" /><span>{pipeline ? 'No rule-order hazards found.' : 'No Studio linter findings.'}</span></div>
  return <>
    {list.map(f => <div key={f.id} className={'setting-row' + (f.severity === 'error' || f.code === 'missing_empty_fallback_reject' ? ' warn-row' : '')}>
      <span className={'dot ' + (f.severity === 'error' ? 'coral' : 'amber')} />
      <div className="setting-info"><div className="setting-name">{f[lang]}</div></div>
      <button type="button" className="line-btn" onClick={() => inspectLine(f.line, 'yaml')}>L{f.line}</button>
      {f.fix && <button type="button" className="btn-tonal" onClick={() => edit('Applied fix', f.fix!)}>Fix</button>}
    </div>)}
  </>
}

function RuleRow({ index, raw, type, target, total, onMove, onTarget, onDelete }: {
  index: number; raw: string; type: string; target: string; total: number
  onMove: (from: number, to: number) => void
  onTarget: (index: number, lane: TargetLane) => void
  onDelete: (index: number) => void
}) {
  const { yaml, line, selectLine, inspectLine } = useStudio()
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: index + 1 })
  const ruleLine = findRuleLine(yaml, index)
  const lane = laneOf(target)
  const isMatch = type === 'MATCH'
  return <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
    className={'rule-item' + (ruleLine === line ? ' is-sel' : '') + (isDragging ? ' is-dragging' : '')}
    onClick={e => { if (!(e.target instanceof Element && e.target.closest('button,[role="combobox"]'))) selectLine(ruleLine) }}>
    <div className="row-nowrap rule-col-num">
      <button type="button" className="grip" {...attributes} {...listeners} aria-label={'Reorder rule ' + (index + 1)}><GripVertical /></button>
      <span className="mono faint">{index + 1}</span>
    </div>
    <code className="mono rule-expr">{raw}</code>
    <div className="rule-col-action">
      <Select className="lane-select" aria-label={'Action for rule ' + (index + 1)} value={lane}
        options={lanes.map(l => ({ value: l, label: laneNames[l] }))}
        onChange={val => onTarget(index, val as TargetLane)} />
    </div>
    <div className="row-nowrap rule-col-order">
      <button type="button" className="btn-icon tiny" aria-label={'Move rule ' + (index + 1) + ' up'}
        disabled={index === 0} onClick={() => onMove(index, index - 1)}><ArrowUp /></button>
      <button type="button" className="btn-icon tiny" aria-label={'Move rule ' + (index + 1) + ' down'}
        disabled={index >= total - 1} onClick={() => onMove(index, index + 1)}><ArrowDown /></button>
    </div>
    <div className="row-nowrap rule-col-end">
      {ruleLine && <button type="button" className="line-btn" onClick={() => inspectLine(ruleLine, 'yaml')}>L{ruleLine}</button>}
      <button type="button" className="btn-icon tiny btn-danger-icon" disabled={isMatch}
        aria-label={'Delete rule ' + (index + 1)} title={isMatch ? 'Catch-all MATCH rule cannot be deleted' : 'Delete rule'}
        onClick={() => onDelete(index)}><Trash2 /></button>
    </div>
  </li>
}

function OrderedRules() {
  const { yaml, rules, edit, t } = useStudio()
  const [filter, setFilter] = useState('')
  const sensors = useDragSensors(sortableKeyboardCoordinates)
  const q = filter.trim().toLowerCase()
  const visible = rules.map((r, index) => ({ r, index })).filter(({ r }) => !q || r.raw.toLowerCase().includes(q))
  const move = (from: number, to: number) => edit('Rule reordered', s => reorderRule(s, from, to))
  const changeTarget = (index: number, lane: TargetLane) => {
    const target = lane === 'direct' ? 'DIRECT' : lane === 'block' ? 'REJECT' : vpnTarget(yaml)
    edit('Updated rule #' + (index + 1) + ' → ' + laneNames[lane], s => updateRuleTarget(s, index, target))
  }
  const remove = (index: number) => edit('Deleted rule #' + (index + 1), s => deleteRule(s, index))

  return <div className="stack">
    <div className="row">
      <span className="pill sky">First matching rule wins</span>
      <span className="muted">{t('Drag grip or use arrows to reorder rules. Delete any rule except MATCH.', 'Перетаскивайте за ручку или используйте стрелки. Можно удалить любое правило, кроме MATCH.')}</span>
      <input className="end filter-input" aria-label="Filter rules" placeholder="Filter rules…"
        value={filter} onChange={e => setFilter(e.target.value)} />
    </div>
    <div className="settings-group">
      <div className="settings-group-head"><span>Rule order checks</span></div>
      <Findings pipeline />
    </div>
    <div className="rules-list-wrap">
      <div className="rule-item rule-header" aria-hidden="true">
        <span>#</span><span>Rule expression</span><span>Action</span><span>Order</span><span>YAML</span>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) move(+active.id - 1, +over.id - 1)
      }}>
        <SortableContext items={visible.map(v => v.index + 1)} strategy={verticalListSortingStrategy}>
          <ol className="rules-list">
            {visible.map(({ r, index }) =>
              <RuleRow key={index + ':' + r.raw} index={index} raw={r.raw} type={r.type} target={r.target}
                total={rules.length} onMove={move} onTarget={changeTarget} onDelete={remove} />)}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  </div>
}

export function Lanes() {
  const { routingView, cards, yaml, rules, region, edit, notify, setTraceTarget, inspectLine, inspectorOpen, t } = useStudio()
  const [input, setInput] = useState('')
  const [lane, setLane] = useState<TargetLane>('vpn')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const sensors = useDragSensors(laneCoordinates)

  if (routingView === 'rules') return <OrderedRules />

  const move: Move = (card, to) => {
    if (card.locked || to === card.lane) return
    if (edit('Moved to ' + laneNames[to], s => moveServiceToLane(s, card.id, to))) {
      if (card.customRule?.value) setTraceTarget(card.customRule.value)
    }
  }

  function remove(card: ServiceCard) {
    if (card.locked) return
    const title = cardTitle(card, region)
    if (card.id === 'ads') {
      edit('Removed ' + title, s => toggleProviderPack(s, 'geosite-ads', false))
      return
    }
    if (card.customRule?.type === 'RULE-SET' && curatedProviderPacks.some(p => p.id === card.customRule!.value)) {
      edit('Removed ' + title, s => toggleProviderPack(s, card.customRule!.value, false))
      return
    }
    if (card.customRule) {
      edit('Removed ' + title, s => removeCustomRule(s, card.ruleIndices[0]))
      return
    }
    edit('Removed ' + title, s => {
      const next = deleteRules(s, card.ruleIndices)
      return card.id === 'tiktok' ? removeRuleProvider(next, 'geosite-tiktok') : next
    })
  }

  function add(host: string) {
    if (!host.trim()) return
    if (edit('Added to ' + laneNames[lane], s => addCustomRule(s, host, lane))) setInput('')
  }

  const catchAll = cards.find(c => c.id === 'global')
  const catchAllLane: TargetLane = catchAll && catchAll.lane !== 'mixed' ? catchAll.lane : 'vpn'
  const laneCards = cards.filter(c => c.active && c.id !== 'global')
  const activeCard = draggingId ? laneCards.find(c => c.id === draggingId) : undefined

  function setCatchAll(next: TargetLane) {
    if (!catchAll || !catchAll.ruleIndices.length) return
    const target = next === 'direct' ? 'DIRECT' : next === 'block' ? 'REJECT' : vpnTarget(yaml)
    edit('Unmatched traffic → ' + laneNames[next], s => updateRuleTarget(s, catchAll.ruleIndices, target))
  }

  return <div className="stack">
    <form className="quick-add" onSubmit={e => { e.preventDefault(); add(input) }}>
      <input aria-label="Add site / IP / port" placeholder="Domain, IP, CIDR or udp:443…"
        value={input} onChange={e => setInput(e.target.value)} />
      <Select aria-label="New rule lane" value={lane}
        options={lanes.map(id => ({ value: id, label: laneNames[id] }))}
        onChange={val => setLane(val as TargetLane)} />
      <button type="submit" className="btn-tonal">+ Add rule</button>
      {['discord.com', 'chatgpt.com', 't.me'].map(host =>
        <button key={host} type="button" className="btn-subtle" onClick={() => add(host)}>+ {host}</button>)}
    </form>

    <DndContext collisionDetection={laneCollision} sensors={sensors}
      onDragStart={({ active }) => setDraggingId(String(active.id))}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={({ active, over }) => {
        setDraggingId(null)
        const card = laneCards.find(c => c.id === active.id)
        if (!card || !over) return
        const targetLane = over.id as TargetLane
        if (targetLane === card.lane) {
          notify(t('Drop onto another lane to reroute · Use Ordered Rules to reorder rules.', 'Перетащите в другую колонку для смены маршрута · Порядок правил меняется в Ordered Rules.'))
          return
        }
        move(card, targetLane)
      }}>
      <div className={'lanes-grid' + (inspectorOpen ? ' with-insp' : '')}>
        {lanes.map(l => {
          const items = laneCards.filter(c => c.lane === l || (c.lane === 'mixed' && l === 'vpn'))
          return <Lane key={l} lane={l} count={items.length}>
            {items.map(card => <Card key={card.id} card={card} move={move} remove={remove} />)}
            {l === 'block' && !cards.find(c => c.id === 'ads')?.active &&
              <button type="button" className="ghost-add"
                onClick={() => edit('Ad blocking enabled', s => moveServiceToLane(s, 'ads', 'block'))}>
                <ShieldBan /> + Block Ads &amp; Trackers
              </button>}
          </Lane>
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeCard && <div className="svc-card drag-overlay">
          <div className="svc-top">
            <GripVertical className="faint" style={{ width: 15, height: 15 }} />
            <strong className="svc-title">{cardTitle(activeCard, region)}</strong>
            <span className="pill">{activeCard.ruleIndices.length} {activeCard.ruleIndices.length === 1 ? 'rule' : 'rules'}</span>
          </div>
        </div>}
      </DragOverlay>
    </DndContext>

    {catchAll && <section className="catchall-row" aria-label="Unmatched traffic">
      <span className={'dot ' + dots[catchAllLane]} />
      <strong>Unmatched traffic</strong>
      <span className="muted">{t('Everything not matched above (MATCH) goes to', 'Весь остальной трафик (MATCH) идёт в')}</span>
      <Select className="lane-select" aria-label="Unmatched traffic destination" value={catchAllLane}
        options={lanes.map(l => ({ value: l, label: laneNames[l] }))}
        onChange={val => setCatchAll(val as TargetLane)} />
      {catchAll.lines[0] && <button type="button" className="line-btn end"
        onClick={() => inspectLine(catchAll.lines[0], 'yaml')}>L{catchAll.lines[0]}</button>}
    </section>}

    <div className="row packs-bar">
      <span className="packs-label">Curated .mrs packs:</span>
      {curatedProviderPacks.map(pack => {
        const active = rules.some(r => r.type === 'RULE-SET' && r.value === pack.id)
        return <button key={pack.id} type="button" className={'btn-subtle' + (active ? ' is-active' : '')}
          aria-pressed={active} onClick={() =>
            edit(pack.name + (active ? ' disabled' : ' enabled'), s => toggleProviderPack(s, pack.id, !active))}>
          <span className={'dot ' + (active ? 'rose' : 'faint')} />{pack.name}
        </button>
      })}
    </div>
  </div>
}
