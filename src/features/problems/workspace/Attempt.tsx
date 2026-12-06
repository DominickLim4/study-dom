import { Pause, Play, Timer } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Button, Dialog, DialogClose, DialogContent, IconButton, SegmentedControl } from '@/ui'
import type { AttemptRating } from '@/vault'
import { problemsStrings } from '@/features/problems/strings'
import { formatElapsed, type Stopwatch } from '@/features/problems/stopwatch'

const text = problemsStrings.attempt

/** The attempt's time, ticking while it runs, with pause and resume. */
export function StopwatchControl({ stopwatch }: { stopwatch: Stopwatch }) {
  const state = useSyncExternalStore(stopwatch.subscribe, () => stopwatch.state)
  const [, tick] = useState(0)
  useEffect(() => {
    if (state !== 'running') return
    const timer = setInterval(() => {
      tick((value) => value + 1)
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [state])
  return (
    <span className="prob-stopwatch" data-state={state}>
      <Timer aria-hidden="true" />
      <span className="prob-stopwatch-time" role="timer" aria-label={text.stopwatch}>
        {formatElapsed(stopwatch.elapsed())}
      </span>
      {state === 'idle' ? null : (
        <IconButton
          label={state === 'running' ? text.pause : text.resume}
          icon={state === 'running' ? <Pause /> : <Play />}
          onClick={() => {
            stopwatch.toggle()
          }}
        />
      )}
    </span>
  )
}

type Rating = AttemptRating | 'none'

const ratingOptions: { value: Rating; label: string }[] = [
  { value: 'none', label: text.ratings.none },
  { value: 'easy', label: text.ratings.easy },
  { value: 'ok', label: text.ratings.ok },
  { value: 'hard', label: text.ratings.hard },
]

/** "Concluir tentativa": what the last run gave, the time, and an optional self-rating. */
export function ConcludeDialog({
  open,
  onOpenChange,
  passed,
  total,
  stopwatch,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  passed: number
  total: number
  stopwatch: Stopwatch
  /**
   * Records the attempt; resolves false when it could not be kept (the dialog stays open). `lesson`:
   * the person asked to write a lesson next (offered here only for a solved attempt; after a failed
   * one the lesson form always follows).
   */
  onConfirm: (rating: AttemptRating | undefined, lesson: boolean) => Promise<boolean>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.dialogTitle} className="prob-dialog">
        {open ? (
          <ConcludeForm
            passed={passed}
            total={total}
            time={formatElapsed(stopwatch.elapsed())}
            offerLesson={total > 0 && passed === total}
            onConfirm={onConfirm}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ConcludeForm({
  passed,
  total,
  time,
  offerLesson,
  onConfirm,
}: {
  passed: number
  total: number
  time: string
  offerLesson: boolean
  onConfirm: (rating: AttemptRating | undefined, lesson: boolean) => Promise<boolean>
}) {
  const [rating, setRating] = useState<Rating>('none')
  const [lesson, setLesson] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <form
      className="prob-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        setBusy(true)
        setFailed(false)
        onConfirm(rating === 'none' ? undefined : rating, offerLesson && lesson).then(
          (kept) => {
            setBusy(false)
            setFailed(!kept)
          },
          () => {
            setBusy(false)
            setFailed(true)
          },
        )
      }}
    >
      <p className="prob-conclude-summary">{text.summary(passed, total, time)}</p>
      <div className="prob-field">
        <span className="prob-field-label">{text.rating}</span>
        <SegmentedControl
          label={text.rating}
          value={rating}
          options={ratingOptions}
          onValueChange={setRating}
        />
      </div>
      {offerLesson ? (
        <label className="prob-check">
          <input
            type="checkbox"
            checked={lesson}
            onChange={(event) => {
              setLesson(event.target.checked)
            }}
          />
          <span>{text.addLesson}</span>
        </label>
      ) : null}
      {failed ? (
        <p className="prob-field-error" role="alert">
          {text.failed}
        </p>
      ) : null}
      <div className="ui-dialog-footer">
        <DialogClose asChild>
          <Button variant="ghost">{text.cancel}</Button>
        </DialogClose>
        <Button type="submit" variant="primary" busy={busy}>
          {text.confirm}
        </Button>
      </div>
    </form>
  )
}
