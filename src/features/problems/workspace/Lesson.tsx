import { useId, useRef, useState } from 'react'
import { Button, Dialog, DialogClose, DialogContent } from '@/ui'
import type { VaultPath } from '@/platform/types'
import { useSession } from '@/session'
import {
  lessonFront,
  saveLesson,
  type LessonDeps,
  type LessonOutcome,
} from '@/features/problems/lessons'
import { problemsStrings } from '@/features/problems/strings'

const text = problemsStrings.lesson

type Failure = Exclude<LessonOutcome['kind'], 'saved'>

/**
 * "O que você errou?": the question (filled in with one about the problem) and the lesson, saved
 * as a review card at the end of the problem's statement only when "Guardar lição" is pressed.
 */
export function LessonDialog({
  open,
  onOpenChange,
  path,
  title,
  fs,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The problem's problem.md. */
  path: VaultPath
  title: string
  fs: LessonDeps['fs']
  onSaved: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.title} description={text.intro} className="prob-dialog">
        {open ? <LessonForm path={path} title={title} fs={fs} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function LessonForm({
  path,
  title,
  fs,
  onSaved,
}: {
  path: VaultPath
  title: string
  fs: LessonDeps['fs']
  onSaved: () => void
}) {
  const session = useSession()
  const ids = useId()
  const [front, setFront] = useState(() => lessonFront(title))
  const [back, setBack] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const backField = useRef<HTMLTextAreaElement>(null)
  const frontField = useRef<HTMLTextAreaElement>(null)
  const backEmpty = failure === 'empty' && back.trim() === ''
  const frontEmpty = failure === 'empty' && front.trim() === ''
  const errorId = `${ids}-error`

  return (
    <form
      className="prob-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        if (front.trim() === '' || back.trim() === '') {
          setFailure('empty')
          // The field that needs text takes the focus.
          ;(back.trim() === '' ? backField : frontField).current?.focus()
          return
        }
        setBusy(true)
        setFailure(null)
        void saveLesson({ fs, flushPending: (at) => session.flushPending(at) }, path, {
          front: front.trim(),
          back: back.trim(),
        }).then((outcome) => {
          setBusy(false)
          if (outcome.kind === 'saved') onSaved()
          else setFailure(outcome.kind)
        })
      }}
    >
      <div className="prob-field">
        <label htmlFor={`${ids}-back`}>{text.backLabel}</label>
        <textarea
          ref={backField}
          id={`${ids}-back`}
          name="lesson"
          className="prob-input"
          rows={3}
          value={back}
          // The dialog opens on the one thing to write.
          autoFocus
          aria-describedby={backEmpty ? `${ids}-hint ${errorId}` : `${ids}-hint`}
          aria-invalid={backEmpty || undefined}
          onChange={(event) => {
            setBack(event.target.value)
          }}
        />
        <p id={`${ids}-hint`} className="prob-field-hint">
          {text.backHint}
        </p>
      </div>
      <div className="prob-field">
        <label htmlFor={`${ids}-front`}>{text.frontLabel}</label>
        <textarea
          ref={frontField}
          id={`${ids}-front`}
          name="question"
          className="prob-input"
          rows={2}
          value={front}
          aria-describedby={frontEmpty ? errorId : undefined}
          aria-invalid={frontEmpty || undefined}
          onChange={(event) => {
            setFront(event.target.value)
          }}
        />
      </div>
      {failure === null ? null : (
        <p id={errorId} className="prob-field-error" role="alert">
          {text[failure]}
        </p>
      )}
      <div className="ui-dialog-footer">
        <DialogClose asChild>
          <Button variant="ghost">{text.skip}</Button>
        </DialogClose>
        <Button type="submit" variant="primary" busy={busy}>
          {text.save}
        </Button>
      </div>
    </form>
  )
}
