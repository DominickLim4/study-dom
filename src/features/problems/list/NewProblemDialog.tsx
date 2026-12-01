import { useId, useState } from 'react'
import { Button, Dialog, DialogClose, DialogContent } from '@/ui'
import {
  DIFFICULTIES,
  entryFromTitle,
  folderName,
  isValidEntry,
  type Difficulty,
  type NewProblem,
} from '@/vault'
import { problemsStrings } from '@/features/problems/strings'

const text = problemsStrings.create

export interface NewProblemDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Creates the problem; a rejection keeps the dialog open with a message. */
  onCreate: (input: NewProblem) => Promise<void>
}

function labels(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function isWebLink(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/** "Novo problema": title, difficulty, topics, patterns, the source link and the cases' function. */
export function NewProblemDialog({ open, onOpenChange, onCreate }: NewProblemDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.title} description={text.description} className="prob-dialog">
        {/* Remounted on each opening: the fields start empty. */}
        {open ? <NewProblemForm onCreate={onCreate} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function NewProblemForm({ onCreate }: { onCreate: (input: NewProblem) => Promise<void> }) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('')
  const [topics, setTopics] = useState('')
  const [patterns, setPatterns] = useState('')
  const [source, setSource] = useState('')
  const [entry, setEntry] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const titleOk = folderName(title) !== null
  const sourceOk = source.trim() === '' || isWebLink(source.trim())
  const derivedEntry = entryFromTitle(title)
  const chosenEntry = entry.trim() === '' ? derivedEntry : entry.trim()
  const entryOk = isValidEntry(chosenEntry)
  const valid = titleOk && sourceOk && entryOk

  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault()
    setTouched(true)
    if (!valid || busy) return
    setBusy(true)
    setFailure(null)
    const input: NewProblem = {
      title: title.trim(),
      topics: labels(topics),
      patterns: labels(patterns),
      entry: chosenEntry,
      ...(difficulty === '' ? {} : { difficulty }),
      ...(source.trim() === '' ? {} : { source: source.trim() }),
    }
    onCreate(input).then(
      () => {
        setBusy(false)
      },
      () => {
        setBusy(false)
        setFailure(text.failed)
      },
    )
  }

  return (
    <form className="prob-form" onSubmit={submit} noValidate>
      <div className="prob-field">
        <label htmlFor={`${id}-title`}>{text.name}</label>
        <input
          id={`${id}-title`}
          className="prob-input"
          value={title}
          placeholder={text.namePlaceholder}
          autoComplete="off"
          aria-invalid={touched && !titleOk}
          aria-describedby={touched && !titleOk ? `${id}-title-error` : undefined}
          onChange={(event) => {
            setTitle(event.target.value)
          }}
        />
        {touched && !titleOk ? (
          <p id={`${id}-title-error`} className="prob-field-error">
            {text.nameMissing}
          </p>
        ) : null}
      </div>

      <div className="prob-field">
        <label htmlFor={`${id}-difficulty`}>{text.difficulty}</label>
        <select
          id={`${id}-difficulty`}
          className="prob-input"
          value={difficulty}
          onChange={(event) => {
            const value = event.target.value
            setDifficulty(DIFFICULTIES.find((option) => option === value) ?? '')
          }}
        >
          <option value="">{text.noDifficulty}</option>
          {DIFFICULTIES.map((value) => (
            <option key={value} value={value}>
              {problemsStrings.difficulty[value]}
            </option>
          ))}
        </select>
      </div>

      <div className="prob-field-row">
        <div className="prob-field">
          <label htmlFor={`${id}-topics`}>{text.topics}</label>
          <input
            id={`${id}-topics`}
            className="prob-input"
            value={topics}
            placeholder={text.topicsPlaceholder}
            autoComplete="off"
            aria-describedby={`${id}-labels-hint`}
            onChange={(event) => {
              setTopics(event.target.value)
            }}
          />
        </div>
        <div className="prob-field">
          <label htmlFor={`${id}-patterns`}>{text.patterns}</label>
          <input
            id={`${id}-patterns`}
            className="prob-input"
            value={patterns}
            placeholder={text.patternsPlaceholder}
            autoComplete="off"
            aria-describedby={`${id}-labels-hint`}
            onChange={(event) => {
              setPatterns(event.target.value)
            }}
          />
        </div>
      </div>
      <p id={`${id}-labels-hint`} className="prob-field-hint">
        {text.labelsHint}
      </p>

      <div className="prob-field">
        <label htmlFor={`${id}-source`}>{text.source}</label>
        <input
          id={`${id}-source`}
          className="prob-input"
          type="url"
          inputMode="url"
          value={source}
          placeholder={text.sourcePlaceholder}
          autoComplete="off"
          aria-invalid={!sourceOk}
          aria-describedby={sourceOk ? undefined : `${id}-source-error`}
          onChange={(event) => {
            setSource(event.target.value)
          }}
        />
        {sourceOk ? null : (
          <p id={`${id}-source-error`} className="prob-field-error">
            {text.sourceInvalid}
          </p>
        )}
      </div>

      <div className="prob-field">
        <label htmlFor={`${id}-entry`}>{text.entry}</label>
        <input
          id={`${id}-entry`}
          className="prob-input prob-code-text"
          value={entry}
          placeholder={derivedEntry}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!entryOk}
          aria-describedby={`${id}-entry-hint`}
          onChange={(event) => {
            setEntry(event.target.value)
          }}
        />
        <p id={`${id}-entry-hint`} className={entryOk ? 'prob-field-hint' : 'prob-field-error'}>
          {entryOk ? text.entryHint(chosenEntry) : text.entryInvalid}
        </p>
      </div>

      {failure === null ? null : (
        <p className="prob-field-error" role="alert">
          {failure}
        </p>
      )}

      <div className="ui-dialog-footer">
        <DialogClose asChild>
          <Button variant="ghost">{text.cancel}</Button>
        </DialogClose>
        <Button type="submit" variant="primary" busy={busy}>
          {text.submit}
        </Button>
      </div>
    </form>
  )
}
