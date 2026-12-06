import { useRef, useState } from 'react'
import { Button, Dialog, DialogContent, SegmentedControl } from '@/ui'
import { Field } from '@/ui/Guide'
import { READING_KINDS, readingInputProblems, type ReadingInput, type ReadingKind } from '@/vault'
import { readingStrings } from './strings'

const text = readingStrings.dialog

export interface NewReadingDialogProps {
  onClose: () => void
  /** Creates the reading; rejects when it could not be written (the dialog stays open). */
  onCreate: (input: ReadingInput) => Promise<void>
}

/**
 * "Nova leitura": a title (required: the app never fetches the link to learn one), the link (http
 * or https, or none) and the kind. Mount it to open it.
 */
export function NewReadingDialog({ onClose, onCreate }: NewReadingDialogProps) {
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [kind, setKind] = useState<ReadingKind>('artigo')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const problems = readingInputProblems({ title, url, kind })
  const titleError = tried && problems.includes('title') ? text.titleMissing : null
  const urlError = tried && problems.includes('url') ? text.urlInvalid : null

  const create = () => {
    if (busy) return
    setTried(true)
    if (problems.length > 0) {
      // The first field to fix takes the keyboard, and its error is read with it.
      ;(problems[0] === 'title' ? titleRef : urlRef).current?.focus()
      return
    }
    setBusy(true)
    setFailure(null)
    onCreate({ title, url: url.trim(), kind }).then(
      () => {
        setBusy(false)
        onClose()
      },
      () => {
        setBusy(false)
        setFailure(text.failed)
      },
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        title={text.title}
        description={text.description}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {text.cancel}
            </Button>
            <Button variant="primary" busy={busy} onClick={create}>
              {text.create}
            </Button>
          </>
        }
      >
        <form
          className="rd-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
          onKeyDown={(event) => {
            // Enter in a field creates, as the button does (the form has two fields).
            if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
            event.preventDefault()
            create()
          }}
        >
          <Field label={text.titleField} hint={text.titleHint} error={titleError}>
            {(control) => (
              <input
                {...control}
                ref={titleRef}
                name="title"
                className="ui-input"
                value={title}
                maxLength={200}
                autoComplete="off"
                required
                onChange={(event) => {
                  setTitle(event.target.value)
                  setFailure(null)
                }}
              />
            )}
          </Field>
          <Field label={text.urlField} hint={text.urlHint} error={urlError} optional>
            {(control) => (
              <input
                {...control}
                ref={urlRef}
                name="url"
                className="ui-input"
                type="url"
                inputMode="url"
                value={url}
                maxLength={2048}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://…"
                onChange={(event) => {
                  setUrl(event.target.value)
                  setFailure(null)
                }}
              />
            )}
          </Field>
          <div className="ui-field">
            <span className="ui-field-label" aria-hidden="true">
              {text.kindField}
            </span>
            <SegmentedControl
              label={text.kindField}
              value={kind}
              options={READING_KINDS.map((value) => ({
                value,
                label: readingStrings.kind[value],
              }))}
              onValueChange={setKind}
            />
          </div>
          {failure === null ? null : (
            <p className="ui-field-error" role="alert">
              {failure}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}
