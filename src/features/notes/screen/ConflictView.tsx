import { CircleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, Notice, SegmentedControl } from '@/ui'
import type { NoteFile } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import { lineDiff, type DiffLine } from './line-diff'

const text = notesStrings.conflict

export interface ConflictViewProps {
  /** My version as it would be saved. */
  mine: string
  theirs: NoteFile
  busy: boolean
  failure: string | null
  onKeepMine: () => void
  onTakeTheirs: () => void
  onKeepBoth: () => void
}

function Version({ title, lines, id }: { title: string; lines: DiffLine[]; id: string }) {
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

/**
 * Both versions side by side (one at a time on a phone, with a switch), with what differs marked,
 * and the three ways out. Nothing is written until one is chosen.
 */
export function ConflictView({
  mine,
  theirs,
  busy,
  failure,
  onKeepMine,
  onTakeTheirs,
  onKeepBoth,
}: ConflictViewProps) {
  const diff = useMemo(() => lineDiff(mine, theirs.body), [mine, theirs.body])
  const [shown, setShown] = useState<'mine' | 'theirs'>('mine')

  return (
    <div className="note-resolve" data-shown={shown}>
      <div className="note-resolve-head" role="alert">
        <CircleAlert className="note-resolve-icon" aria-hidden="true" />
        <div>
          <p className="note-resolve-title">{text.title}</p>
          <p className="note-resolve-body">{text.body}</p>
        </div>
      </div>
      <div className="note-resolve-actions">
        <Button variant="primary" busy={busy} onClick={onKeepMine}>
          {text.keepMine}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onTakeTheirs}>
          {text.takeTheirs}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onKeepBoth}>
          {text.keepBoth}
        </Button>
      </div>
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
      {failure === null ? null : (
        <Notice tone="negative" role="alert">
          {failure}
        </Notice>
      )}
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
        <Version title={text.mine} lines={diff.mine} id="note-version-mine" />
        <Version title={text.theirs} lines={diff.theirs} id="note-version-theirs" />
      </div>
    </div>
  )
}
