import { CircleAlert, CircleDot, Check, LoaderCircle, ShieldAlert } from 'lucide-react'
import type { BufferView } from '@/features/notes/buffer/note-buffer'
import { notesStrings } from '@/features/notes/strings'

const text = notesStrings.status
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * The note's save state, in the header and nowhere else: no message per save. Only the states
 * that need the person (a conflict, a missing file, a failed save) are announced to screen
 * readers, by the panels that explain them.
 */
export function SaveStatus({ view }: { view: BufferView }) {
  const { status } = view
  let label: string
  let tone: 'quiet' | 'busy' | 'attention' = 'quiet'
  let icon = <Check aria-hidden="true" />
  switch (status.kind) {
    case 'saved':
      label = view.savedAt === null ? text.saved : text.savedAt(time.format(view.savedAt))
      break
    case 'dirty':
      label = text.dirty
      icon = <CircleDot aria-hidden="true" />
      break
    case 'saving':
      label = text.saving
      tone = 'busy'
      icon = <LoaderCircle aria-hidden="true" />
      break
    case 'conflict':
      label = text.conflict
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
    case 'missing':
      label = text.missing
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
    case 'error':
      label = text.error
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
  }
  const unprotected = view.unsaved && view.draft.kind === 'failed'
  return (
    <p className="note-status" data-tone={tone} data-state={status.kind}>
      {icon}
      <span>{label}</span>
      {unprotected && view.draft.kind === 'failed' ? (
        <span className="note-status-warning" title={text.draftFailedDetail(view.draft.code)}>
          <ShieldAlert aria-hidden="true" />
          <span className="ui-visually-hidden">{text.draftFailed}</span>
        </span>
      ) : null}
    </p>
  )
}
