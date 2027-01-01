import { useEffect, useMemo, useRef, useState } from 'react'
import { minimalSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, lineNumbers } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { yaml } from '@codemirror/lang-yaml'
import { tags } from '@lezer/highlight'
import { X } from 'lucide-react'
import { lineDiff } from '@/core/diff'
import { lintYaml } from '@/core/linter'
import { presets } from '@/core/presets'
import { Select } from './controls'
import { message, useStudio } from './studio'

const syntax = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: 'var(--primary)', fontWeight: '620' },
  { tag: [tags.string, tags.content], color: 'var(--sage)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--sky)' },
  { tag: tags.comment, color: 'var(--faint)', fontStyle: 'italic' },
  { tag: [tags.punctuation, tags.operator], color: 'var(--amber)' },
])

function Diff({ source, base }: { source: string; base: string }) {
  const lines = useMemo(() => lineDiff(base, source), [base, source])
  const changed = useMemo(() => lines.filter(l => l.kind !== 'equal').length, [lines])
  return <div className="diff-wrap">
    <div className="yaml-subbar">
      <span>{changed ? `${changed} changed ${changed === 1 ? 'line' : 'lines'}` : 'Identical to baseline'}</span>
    </div>
    <pre className="diff" tabIndex={0}>{lines.map(({ kind, text, oldLine, newLine }, i) =>
      <div key={i} className={kind}>
        <span className="diff-num">{String(oldLine ?? '').padStart(3)} {String(newLine ?? '').padStart(3)}</span>
        <span>{kind === 'add' ? ' + ' : kind === 'remove' ? ' − ' : '   '}{text}</span>
      </div>)}</pre>
  </div>
}

export default function XRay() {
  const studio = useStudio()
  const {
    source, baseline, line, lineRequest, cards, t, lang, core,
    inspectorTab, setInspectorTab, setInspectorOpen,
  } = studio
  const latest = useRef(studio)
  latest.current = studio
  const mount = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const [draft, setDraft] = useState(source)
  const [error, setError] = useState('')
  const [diffBase, setDiffBase] = useState<'session' | 'default'>('session')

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
    const pos = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line))).from
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
    return () => {
      // Closing the inspector can beat the debounce; apply valid edits safely on unmount.
      const text = view.state.sliceDoc()
      if (text !== latest.current.source) latest.current.change('YAML updated', { source: text })
      view.destroy()
    }
  }, [])

  // Sync external visual edits into CodeMirror without discarding an intentional invalid draft.
  useEffect(() => {
    const view = editor.current
    if (!view) return
    if (source !== view.state.sliceDoc() && !error) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } })
      setDraft(source)
    }
  }, [source, error])

  // Jump & scroll CodeMirror when user clicks a card, rule, setting, or finding.
  useEffect(() => {
    const view = editor.current
    if (!view || !lineRequest) return
    const clamped = Math.max(1, Math.min(view.state.doc.lines, line))
    const pos = view.state.doc.line(clamped).from
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
  }, [line, lineRequest])

  useEffect(() => {
    const timeout = setTimeout(() => {
      const view = editor.current
      if (!view) return
      const diagnostics: Diagnostic[] = []
      const range = (n: number) => view.state.doc.line(Math.max(1, Math.min(n, view.state.doc.lines)))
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

  function revertDraft() {
    const view = editor.current
    if (!view) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } })
    setDraft(source)
    setError('')
  }

  const card = cards.find(c => c.lines.includes(line))
  const diffSource = diffBase === 'session' ? baseline : presets.daily.yaml

  return <div className="insp-shell">
    <div className="insp-head">
      <div className="seg" role="tablist" aria-label="Inspector mode">
        <button type="button" role="tab" aria-selected={inspectorTab === 'yaml'}
          className={inspectorTab === 'yaml' ? 'is-active' : ''}
          onClick={() => setInspectorTab('yaml')}>YAML</button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'diff'}
          className={inspectorTab === 'diff' ? 'is-active' : ''}
          onClick={() => setInspectorTab('diff')}>Diff</button>
      </div>
      {inspectorTab === 'diff' ? <Select aria-label="Diff baseline" className="insp-select"
        value={diffBase}
        options={[{ value: 'session', label: 'vs Session start' }, { value: 'default', label: 'vs Daily Driver' }]}
        onChange={val => setDiffBase(val as 'session' | 'default')} />
        : <span className="insp-meta mono">L{line}{card ? ' · ' + (card.customRule?.value ?? card.id) : ''}</span>}
      <button type="button" className="btn-icon end" aria-label="Close YAML inspector"
        onClick={() => setInspectorOpen(false)}><X /></button>
    </div>

    {error ? <div className="yaml-draft-banner" role="status">
      <span><strong>Draft contains errors:</strong> {error}. Visual editor shows last valid version.</span>
      <button type="button" className="btn-subtle tiny-btn end" onClick={revertDraft}>Revert</button>
    </div> : <div className="yaml-subbar" role="status">
      <span>{draft !== source ? 'Checking YAML…' : t('Live sync · valid edits apply automatically.', 'Живая синхронизация · правки применяются автоматически.')}</span>
    </div>}

    <div className="editor" hidden={inspectorTab !== 'yaml'} ref={mount} />
    {inspectorTab === 'diff' && <Diff source={draft} base={diffSource} />}
  </div>
}
