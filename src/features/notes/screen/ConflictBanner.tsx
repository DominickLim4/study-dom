import { useEffect, useId, useMemo, useState } from 'react'
import { Button, ConfirmDialog, Notice, SegmentedControl } from '@/ui'
import type { NoteFile } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import { lineDiff, type DiffLine } from './line-diff'

const text = notesStrings.conflict

/** How long the comparison waits after a keystroke before it diffs my version again. */
const COMPARE_DELAY_MS = 250

export const COMPARISON_ID = 'note-conflict-comparison'

export interface ConflictBannerProps {
  /** My version holds text the file does not have: taking theirs must be confirmed. */
  unsaved: boolean
  busy: boolean
  failure: string | null
  comparing: boolean
  onCompare: (open: boolean) => void
  onKeepMine: () => void
  onTakeTheirs: () => void
  onKeepBoth: () => void
}

/**
 * The conflict, announced in the note's header without taking the focus: the editor stays as it
 * is, and the three ways out apply to the text as it is when one is chosen.
 */
export function ConflictBanner({
  unsaved,
  busy,
  failure,
  comparing,
  onCompare,
  onKeepMine,
  onTakeTheirs,
  onKeepBoth,
}: ConflictBannerProps) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="note-banner">
      <Notice tone="warning" role="status" title={text.title}>
        <p>{text.body}</p>
        <div className="note-resolve-actions">
          <Button size="sm" variant="primary" busy={busy} onClick={onKeepMine}>
            {text.keepMine}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (unsaved) setConfirming(true)
              else onTakeTheirs()
            }}
          >
            {text.takeTheirs}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onKeepBoth}>
            {text.keepBoth}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={comparing}
            aria-controls={comparing ? COMPARISON_ID : undefined}
            onClick={() => {
              onCompare(!comparing)
            }}
          >
            {text.compare}
          </Button>
        </div>
        {failure === null ? null : (
          <p className="note-banner-failure" role="alert">
            {failure}
          </p>
        )}
      </Notice>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={text.takeTheirsTitle}
        description={text.takeTheirsBody}
        confirmLabel={text.takeTheirs}
        onConfirm={() => {
          setConfirming(false)
          onTakeTheirs()
        }}
      />
    </div>
  )
}

function Version({ title, lines }: { title: string; lines: DiffLine[] }) {
  // Two notes can be in conflict side by side: ids are per instance.
  const id = useId()
  const changed = lines.filter((line) => line.changed).length
  return (
    <section className="note-version" aria-labelledby={id}>
      <header className="note-version-head">
        <h2 id={id}>{title}</h2>
        <span className="note-version-count">{text.changedLines(changed)}</span>
      </header>
      <pre className="note-version-text" tabIndex={0} aria-labelledby={id}>
        {lines.length === 1 && lines[0]?.text === '' ? (
          <span className="note-version-empty">{text.empty}</span>
        ) : (
          lines.map((line, index) => (
            <span
              key={index}
              className="note-version-line"
              data-changed={line.changed || undefined}
            >
              {line.text === '' ? '​' : line.text}
              {'\n'}
            </span>
          ))
        )}
      </pre>
    </section>
  )
}

export interface ConflictComparisonProps {
  /** My version as it would be saved now. */
  mine: () => string
  theirs: NoteFile
  /** Calls back on every change of my version (the editor's updates); returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void
}

/**
 * Both versions side by side (one at a time on a phone, with a switch), with what differs marked.
 * Opened on demand; my side follows the typing, a moment behind.
 */
export function ConflictComparison({ mine, theirs, subscribe }: ConflictComparisonProps) {
  const [current, setCurrent] = useState(mine)
  const [shown, setShown] = useState<'mine' | 'theirs'>('mine')

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const stop = subscribe(() => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        setCurrent(mine())
      }, COMPARE_DELAY_MS)
    })
    return () => {
      stop()
      if (timer !== null) clearTimeout(timer)
    }
  }, [mine, subscribe])

  const diff = useMemo(() => lineDiff(current, theirs.body), [current, theirs.body])

  return (
    <section
      id={COMPARISON_ID}
      className="note-resolve"
      data-shown={shown}
      aria-label={text.compareLabel}
    >
      <ul className="note-resolve-hints">
        <li>
          <strong>{text.keepMine}:</strong> {text.keepMineHint}
        </li>
        <li>
          <strong>{text.takeTheirs}:</strong> {text.takeTheirsHint}
        </li>
        <li>
          <strong>{text.keepBoth}:</strong> {text.keepBothHint}
        </li>
      </ul>
      <div className="note-resolve-switch">
        <SegmentedControl
          label={text.switchLabel}
          value={shown}
          options={[
            { value: 'mine', label: text.mine },
            { value: 'theirs', label: text.theirs },
          ]}
          onValueChange={setShown}
        />
      </div>
      <div className="note-versions">
        <Version title={text.mine} lines={diff.mine} />
        <Version title={text.theirs} lines={diff.theirs} />
      </div>
    </section>
  )
}
