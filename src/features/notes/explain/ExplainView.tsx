import { ArrowLeft, Columns2, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, ConfirmDialog, Notice } from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { ExplainDraft, ExplainDrafts } from './drafts'
import type { KeepOutcome } from './keep'
import './explain.css'

const text = notesStrings.explain

/** How long typing rests before the draft is written to the device. */
const DRAFT_DELAY_MS = 250

export interface ExplainViewProps {
  path: VaultPath
  /** The note's shown name. */
  title: string
  drafts: ExplainDrafts
  /** The draft left on the device, if any. */
  initial: ExplainDraft | null
  /** "Guardar": appends the text to today's daily note and records the note as studied. */
  keep: (text: string) => Promise<KeepOutcome>
  /** The note, read-only, shown beside the text by "Comparar". */
  note: ReactNode
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** Leaves the explanation (kept, discarded, or put aside with "Voltar à nota"). */
  onClose: () => void
}

/**
 * "Explicar de memória": the note is hidden and a blank field takes its place, for the person to
 * write what they remember. The draft stays on the device while they type and after a reload.
 * "Comparar" puts the note, read-only, beside the text (one under the other where narrow);
 * "Guardar" appends the text to today's daily note; "Descartar" forgets it, once confirmed.
 * A working screen: nothing moves.
 */
export function ExplainView({
  path,
  title,
  drafts,
  initial,
  keep,
  note,
  announce,
  onClose,
}: ExplainViewProps) {
  const [value, setValue] = useState(initial?.text ?? '')
  const [comparing, setComparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const headingId = useId()
  const fieldId = useId()
  const ledeId = useId()

  // The draft as typed, and whether the explanation is over (kept, discarded, put aside): an
  // explanation left any other way (another note, another screen) is still open next time.
  const latest = useRef(value)
  const finished = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persist = useRef(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    void drafts.save(path, { text: latest.current, open: true }).catch(() => undefined)
  })

  useEffect(() => {
    const save = persist.current
    save()
    return () => {
      if (!finished.current) save()
      else if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  useEffect(() => {
    const element = field.current
    if (element === null) return
    element.focus({ preventScroll: true })
    element.setSelectionRange(element.value.length, element.value.length)
  }, [])

  const change = (next: string) => {
    setValue(next)
    latest.current = next
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(persist.current, DRAFT_DELAY_MS)
  }

  const finish = () => {
    finished.current = true
    if (timer.current !== null) clearTimeout(timer.current)
    onClose()
  }

  const onKeep = () => {
    if (busy || value.trim() === '') return
    setBusy(true)
    setFailure(null)
    // A draft save still waiting for the typing to rest would land after the discard below and
    // bring the draft back: it is dropped now, and made again if keeping fails.
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    keep(value).then(
      async (outcome) => {
        if (!outcome.kept) {
          setBusy(false)
          setFailure(
            outcome.reason === 'blocked' && outcome.where === 'text'
              ? text.failed.blockedText
              : text.failed[outcome.reason],
          )
          persist.current()
          return
        }
        await drafts.discard(path).catch(() => undefined)
        const message =
          outcome.studied === 'saved' ? text.kept.saved(title) : text.kept[outcome.studied]
        announce(message, outcome.studied === 'failed' ? 'negative' : 'positive')
        finish()
      },
      () => {
        setBusy(false)
        setFailure(text.failed.error)
        persist.current()
      },
    )
  }

  const empty = value.trim() === ''

  return (
    <section className="note-explain" aria-labelledby={headingId}>
      <header className="note-explain-head">
        <h2 id={headingId} className="note-explain-title">
          {text.heading}
        </h2>
        <p id={ledeId} className="note-explain-lede">
          {text.lede}
        </p>
      </header>
      <div className="note-explain-panes" data-comparing={comparing || undefined}>
        <div className="note-explain-pane">
          <label htmlFor={fieldId} className="note-explain-label">
            {text.field(title)}
          </label>
          <textarea
            ref={field}
            id={fieldId}
            className="note-explain-field"
            name="explanation"
            value={value}
            placeholder={text.placeholder}
            aria-describedby={ledeId}
            autoComplete="off"
            spellCheck
            // Read-only while it is kept, so the keys stay here if it fails.
            readOnly={busy}
            onChange={(event) => {
              change(event.currentTarget.value)
            }}
          />
        </div>
        {comparing ? (
          <section className="note-explain-pane note-explain-note" aria-label={text.theNote}>
            <p className="note-explain-label" aria-hidden="true">
              {text.theNote}
            </p>
            {note}
          </section>
        ) : null}
      </div>
      {failure === null ? null : (
        <Notice tone="negative" role="alert">
          {failure}
        </Notice>
      )}
      <div className="note-explain-actions">
        <div className="note-explain-actions-start">
          <Button
            variant="ghost"
            icon={<ArrowLeft />}
            disabled={busy}
            onClick={() => {
              void drafts.save(path, { text: latest.current, open: false }).catch(() => undefined)
              finish()
            }}
          >
            {text.back}
          </Button>
          <Button
            variant="danger"
            icon={<Trash2 />}
            disabled={busy}
            onClick={() => {
              setConfirming(true)
            }}
          >
            {text.discard}
          </Button>
        </div>
        <div className="note-explain-actions-end">
          <Button
            icon={<Columns2 />}
            aria-pressed={comparing}
            disabled={busy}
            onClick={() => {
              setComparing(!comparing)
            }}
          >
            {text.compare}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={empty}
            title={empty ? text.keepHint : undefined}
            onClick={onKeep}
          >
            {text.keep}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={text.discardTitle}
        description={text.discardBody}
        confirmLabel={text.discardConfirm}
        onConfirm={() => {
          setConfirming(false)
          void drafts.discard(path).catch(() => undefined)
          announce(text.discarded, 'positive')
          finish()
        }}
      />
    </section>
  )
}
