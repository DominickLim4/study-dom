import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { notesStrings } from '@/features/notes/strings'
import { checkName } from './names'
import type { TreeKind } from './tree-model'
import './files.css'

const text = notesStrings.files

export interface NameFieldProps {
  kind: TreeKind
  initial: string
  label: string
  /** A field for something new: leaving it empty cancels instead of complaining. */
  creating?: boolean
  /** Resolves true when the name was taken; false keeps the field open to try another. */
  onCommit: (typed: string) => Promise<boolean>
  onCancel: () => void
  className?: string
  /**
   * For a name that is not a file's (a separator's): why `value` cannot be used, or null. Without
   * it the name is checked as the file name the vault would write.
   */
  validate?: (value: string) => string | null
}

/**
 * A name typed in place (rename, new note, new folder). Under it, the file name the vault will
 * write when it differs from what was typed, or why the name cannot be used. Enter or leaving the
 * field saves; Escape cancels.
 */
export function NameField({
  kind,
  initial,
  label,
  creating = false,
  onCommit,
  onCancel,
  className,
  validate,
}: NameFieldProps) {
  const [value, setValue] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const hintId = useId()
  const invalid = validate === undefined ? null : validate(value)
  const check =
    validate === undefined
      ? checkName(kind, value)
      : invalid === null
        ? ({ ok: true, fileName: value, changed: false } as const)
        : ({ ok: false, reason: 'unusable' } as const)

  useEffect(() => {
    const element = input.current
    if (element === null) return
    element.focus()
    // The name without its extension is selected, ready to be typed over.
    const dot = kind === 'file' ? initial.lastIndexOf('.') : -1
    element.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial, kind])

  const finish = async (confirmed: boolean) => {
    if (done.current || busy) return
    const unchanged = value.trim() === initial.trim()
    // Enter on an empty new note makes an untitled one; leaving the field empty cancels.
    const untitled = creating && confirmed && kind === 'note' && value.trim() === ''
    if (untitled) {
      setBusy(true)
      const accepted = await onCommit('')
      setBusy(false)
      if (accepted) done.current = true
      return
    }
    if ((creating && value.trim() === '') || (!creating && unchanged)) {
      done.current = true
      onCancel()
      return
    }
    if (!check.ok) {
      setTouched(true)
      return
    }
    setBusy(true)
    const accepted = await onCommit(value)
    setBusy(false)
    if (accepted) done.current = true
    else input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The tree's own keys (arrows, letters, Delete, F2) stay out of a field being typed in.
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      void finish(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      done.current = true
      onCancel()
    }
  }

  let hint: string | null = null
  if (!check.ok && (touched || value !== '')) {
    hint = invalid ?? (check.reason === 'empty' ? text.nameEmpty : text.nameUnusable)
  } else if (check.ok && check.changed) {
    hint = text.savesAs(check.fileName)
  }

  return (
    <span className={['files-name-field', className].filter(Boolean).join(' ')}>
      <input
        ref={input}
        className="files-name-input"
        value={value}
        aria-label={label}
        aria-invalid={!check.ok && hint !== null}
        aria-describedby={hint === null ? undefined : hintId}
        disabled={busy}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setValue(event.target.value)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          void finish(false)
        }}
        onClick={(event) => {
          event.stopPropagation()
        }}
        onDragStart={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
      />
      {hint === null ? null : (
        <span
          id={hintId}
          className="files-name-hint"
          data-tone={check.ok ? 'quiet' : 'negative'}
          role={check.ok ? undefined : 'alert'}
        >
          {hint}
        </span>
      )}
    </span>
  )
}
