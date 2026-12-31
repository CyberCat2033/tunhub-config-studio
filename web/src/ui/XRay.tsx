import { useEffect, useMemo, useRef, useState } from 'react'
import { minimalSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, lineNumbers } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { yaml } from '@codemirror/lang-yaml'
import { tags } from '@lezer/highlight'
import { lineDiff } from '@/core/diff'
import { lintYaml } from '@/core/linter'
import { presets } from '@/core/presets'
import { Dialog, Snackbar } from './controls'
import { message, useStudio } from './studio'

const syntax = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: 'var(--primary)', fontWeight: '650' },
  { tag: [tags.string, tags.content], color: 'var(--sage)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--sky)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [tags.punctuation, tags.operator], color: 'var(--amber)' },
])

function Diff({ source }: { source: string }) {
  const lines = useMemo(() => lineDiff(presets.daily.yaml, source), [source])
  return <pre className="diff" tabIndex={0}>{lines.map(({ kind, text, oldLine, newLine }, i) =>
    <div key={i} className={kind}>{String(oldLine ?? '').padStart(4)} {String(newLine ?? '').padStart(4)}
      {kind === 'add' ? ' + ' : kind === 'remove' ? ' − ' : '   '}{text}</div>)}</pre>
}

export default function XRay() {
  const studio = useStudio()
  const { source, line, cards, t, lang, core } = studio
  const latest = useRef(studio)
  latest.current = studio
  const mount = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const [diff, setDiff] = useState(false)
  const [draft, setDraft] = useState(source)
  const [error, setError] = useState('')
  useEffect(() => {
    const view = new EditorView({
      parent: mount.current!,
      doc: source,
      extensions: [
        minimalSetup, yaml(), syntaxHighlighting(syntax), lineNumbers(), highlightActiveLine(), lintGutter(),
        EditorState.lineSeparator.of(studio.yaml.eol),
        EditorView.contentAttributes.of({ 'aria-label': 'Edit YAML' }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) setDraft(update.state.sliceDoc())
          if (update.selectionSet || update.docChanged) {
            latest.current.setLine(update.state.doc.lineAt(update.state.selection.main.head).number)
          }
        }),
      ],
    })
    editor.current = view
    const pos = view.state.doc.line(Math.min(view.state.doc.lines, line)).from
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
    return () => {
      // Closing the sheet can beat the debounce. Reuse the same safe apply gate.
      const text = view.state.sliceDoc()
      if (text !== latest.current.source) latest.current.change('YAML updated', { source: text })
      view.destroy()
    }
  }, [])
  useEffect(() => {
    const view = editor.current!
    if (source !== view.state.sliceDoc()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } })
    }
  }, [source])
  useEffect(() => {
    const timeout = setTimeout(() => {
      const view = editor.current!
      const diagnostics: Diagnostic[] = []
      const range = (n: number) => view.state.doc.line(Math.min(n, view.state.doc.lines))
      try {
        for (const f of lintYaml(draft, core === 'mihomo' ? core : 'concord')) {
          const { from, to } = range(f.line)
          diagnostics.push({ from, to, severity: f.severity, message: f[lang] })
        }
        setError('')
        if (draft !== latest.current.source) latest.current.change('YAML updated', { source: draft })
      } catch (err) {
        const { from, to } = range(err instanceof Error && typeof err.cause === 'number' ? err.cause : latest.current.line)
        diagnostics.push({ from, to, severity: 'error', message: message(err) })
        setError(message(err))
      }
      view.dispatch(setDiagnostics(view.state, diagnostics))
    }, draft === source ? 0 : 350)
    return () => clearTimeout(timeout)
  }, [draft, source, lang, core])
  const card = cards.find(c => c.lines.includes(line))
  return <Dialog title="X-Ray YAML" slide>
    <div className="row">
      <button aria-pressed={!diff} onClick={() => setDiff(false)}>YAML</button>
      <button aria-pressed={diff} onClick={() => setDiff(true)}>Diff vs Default</button>
      <span className="end">Line {line}{card && ' · ' + (card.customRule?.value ?? card.id)}</span>
    </div>
    <p role="status" className={error ? 'danger' : ''}>
      {error ? t('Draft not applied. ', 'Черновик не применён. ') + error : draft !== source ? 'Checking…' :
        t('Valid edits apply automatically. Choose a line to highlight its card.', 'Корректные правки применяются автоматически. Выберите строку для подсветки карточки.')}
    </p>
    <div className="editor" hidden={diff} ref={mount} />
    {diff && <Diff source={draft} />}
    <Snackbar />
  </Dialog>
}
