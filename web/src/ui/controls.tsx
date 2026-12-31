import { useEffect, useRef, type ReactNode } from 'react'
import { useStudio } from './studio'

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return <button type="button" className="switch" role="switch" aria-checked={checked} aria-label={label} onClick={onChange}>
    <span>{label}</span><span className={'sw' + (checked ? ' on' : '')} />
  </button>
}

export function Dialog({ title, slide, children }: { title: string; slide?: boolean; children: ReactNode }) {
  const { setSheet } = useStudio()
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
  return <dialog ref={ref} aria-label={title} className={slide ? 'sheet' : ''} onCancel={() => setSheet(null)}
    onClick={e => { if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) setSheet(null) }}>
    <div className="row"><h2>{title}</h2><button className="end" onClick={() => setSheet(null)}>Close · Esc</button></div>
    {children}
  </dialog>
}

export function Snackbar() {
  const { notice, canUndo, canRedo, travel } = useStudio()
  return notice && <div className="snackbar" role="status"><span>{notice.text}</span>
    {canUndo && <button className="snack-undo" onClick={() => travel()}>Undo</button>}
    {canRedo && <button className="snack-undo" onClick={() => travel(true)}>Redo</button>}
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
