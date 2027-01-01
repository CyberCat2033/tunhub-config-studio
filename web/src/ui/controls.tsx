import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, X } from 'lucide-react'
import { useStudio } from './studio'

export interface SelectOption { value: string; label: string }

export function Select({
  value, options, onChange, disabled, className = '', id, 'aria-label': ariaLabel,
}: {
  value: string
  options: readonly (string | SelectOption)[]
  onChange: (value: string) => void
  disabled?: boolean
  className?: string
  id?: string
  'aria-label'?: string
}) {
  const items: SelectOption[] = options.map(o => typeof o === 'string' ? { value: o, label: o } : o)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(() => Math.max(0, items.findIndex(o => o.value === value)))
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; above: boolean }>()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const current = items.find(o => o.value === value) ?? items[0]

  useEffect(() => {
    if (!open) return
    const idx = items.findIndex(o => o.value === value)
    setActive(idx >= 0 ? idx : 0)
  }, [open, value])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect()
      if (!r) return
      const estHeight = Math.min(260, items.length * 34 + 12)
      const spaceBelow = window.innerHeight - r.bottom
      const above = spaceBelow < estHeight && r.top > spaceBelow
      const minWidth = Math.max(r.width, 132)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - minWidth - 8))
      setPos({ top: above ? Math.max(8, r.top - 5) : r.bottom + 5, left, minWidth, above })
    }
    place()
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!triggerRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false)
    }
    const onScroll = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return
      setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, items.length])

  function choose(val: string) {
    setOpen(false)
    if (val !== value) onChange(val)
    triggerRef.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled) return
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setOpen(true)
      }
      return
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault()
      setOpen(false)
      return
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % items.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + items.length) % items.length) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (items[active]) choose(items[active].value)
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase()
      const idx = items.findIndex(o => o.label.toLowerCase().startsWith(ch))
      if (idx >= 0) setActive(idx)
    }
  }

  return <>
    <button ref={triggerRef} id={id} type="button" role="combobox"
      aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
      disabled={disabled} className={'select-trigger ' + className + (open ? ' is-open' : '')}
      onClick={() => !disabled && setOpen(v => !v)} onKeyDown={onKeyDown}>
      <span className="select-val">{current?.label ?? value}</span>
      <ChevronDown className="select-chev" aria-hidden="true" />
    </button>
    {open && pos && createPortal(
      <ul ref={listRef} role="listbox" aria-label={ariaLabel}
        className={'select-menu' + (pos.above ? ' above' : '')}
        style={{ top: pos.top, left: pos.left, minWidth: pos.minWidth }}
        onClick={e => e.stopPropagation()}>
        {items.map((opt, idx) => {
          const selected = opt.value === value
          return <li key={opt.value} role="option" aria-selected={selected}
            className={'select-opt' + (selected ? ' is-selected' : '') + (idx === active ? ' is-active' : '')}
            onMouseEnter={() => setActive(idx)}
            onMouseDown={e => { e.preventDefault(); choose(opt.value) }}>
            <span>{opt.label}</span>
            {selected && <Check className="select-check" aria-hidden="true" />}
          </li>
        })}
      </ul>,
      triggerRef.current?.closest('dialog') ?? document.body,
    )}
  </>
}

export function Switch({ label, checked, onChange, hideLabel = false }: {
  label: string; checked: boolean; onChange: () => void; hideLabel?: boolean
}) {
  return <button type="button" className={'switch' + (hideLabel ? ' compact' : '')} role="switch"
    aria-checked={checked} aria-label={label} onClick={onChange}>
    {!hideLabel && <span>{label}</span>}
    <span className={'sw' + (checked ? ' on' : '')} />
  </button>
}

export function Modal({ title, subtitle, onClose, children }: {
  title: string; subtitle?: string; onClose?: () => void; children: ReactNode
}) {
  const { setModal } = useStudio()
  const close = onClose ?? (() => setModal(null))
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement
    if (dialog.showModal) dialog.showModal()
    else dialog.open = true
    return () => {
      dialog.close?.()
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} aria-label={title} className="studio-dialog" onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="dialog-head">
      <div className="row"><h2>{title}</h2>{subtitle && <span className="pill rose">{subtitle}</span>}</div>
      <button type="button" className="btn-icon end" aria-label="Close" onClick={close}><X /></button>
    </div>
    <div className="dialog-body">{children}</div>
  </dialog>
}

export function Snackbar() {
  const { notice, canUndo, canRedo, travel } = useStudio()
  if (!notice) return null
  return <div className="snackbar" role="status" aria-live="polite">
    <span>{notice.text}</span>
    {notice.undoable && canUndo && <button type="button" className="snack-action" onClick={() => travel()}>Undo</button>}
    {canRedo && !notice.undoable && <button type="button" className="snack-action" onClick={() => travel(true)}>Redo</button>}
  </div>
}

export function download(name: string, content: string, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function readFile(file: File, max: number) {
  return new Promise<string>((resolve, reject) => {
    if (file.size > max) return reject(new Error('File too large'))
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read file'))
    reader.onload = () => {
      try { resolve(new TextDecoder('utf-8', { fatal: true }).decode(reader.result as ArrayBuffer)) }
      catch { reject(new Error('Expected UTF-8 text')) }
    }
    reader.readAsArrayBuffer(file)
  })
}
