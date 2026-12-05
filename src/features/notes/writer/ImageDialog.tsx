import { ImagePlus } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button, Dialog, DialogContent } from '@/ui'
import { Field } from '@/ui/Guide'
import { writerStrings } from './strings'

const text = writerStrings

export interface ImageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'insert' a new image; 'describe' the one selected (its description only). */
  mode: 'insert' | 'describe'
  /** The selected image's description, in 'describe'. */
  initialAlt: string
  /**
   * Stores the file and puts the image at the caret, described by `alt`; resolves null when done,
   * or the reason it was refused, in plain words, to show next to the action.
   */
  onInsert: (file: File, alt: string) => Promise<string | null>
  onDescribe: (alt: string) => void
}

/**
 * "Inserir imagem": choose a file and describe it, then insert. A refusal (type, size, the
 * course's room) is shown beside the action and the dialog stays, with what was chosen. In
 * 'describe' mode, only the description of the selected image changes.
 */
export function ImageDialog(props: ImageDialogProps) {
  const { open, onOpenChange, mode } = props
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent
          title={mode === 'insert' ? text.imageDialog : text.imageEditDialog}
          description={mode === 'insert' ? text.imageIntro : undefined}
          className="note-image-dialog"
        >
          <ImageForm {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function ImageForm({ onOpenChange, mode, initialAlt, onInsert, onDescribe }: ImageDialogProps) {
  const [file, setFile] = useState<File | null>(null)
  const [alt, setAlt] = useState(initialAlt)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const chosenId = useId()

  const submit = () => {
    if (mode === 'describe') {
      onDescribe(alt.trim())
      onOpenChange(false)
      return
    }
    if (file === null) {
      setProblem(text.imageMissing)
      picker.current?.focus()
      return
    }
    setBusy(true)
    setProblem(null)
    onInsert(file, alt.trim()).then(
      (refused) => {
        setBusy(false)
        if (refused === null) onOpenChange(false)
        else setProblem(refused)
      },
      () => {
        setBusy(false)
        setProblem(text.imageFailed)
      },
    )
  }

  return (
    <form
      className="note-image-form"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {mode === 'insert' ? (
        <div className="note-image-file">
          <span className="ui-field-label" id={`${chosenId}-label`}>
            {text.imageFile}
          </span>
          <div className="note-image-file-row">
            <input
              ref={picker}
              id={`${chosenId}-input`}
              className="note-image-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg"
              aria-labelledby={`${chosenId}-label`}
              aria-describedby={chosenId}
              onChange={(event) => {
                setFile(event.currentTarget.files?.[0] ?? null)
                setProblem(null)
              }}
            />
            <Button
              type="button"
              icon={<ImagePlus />}
              onClick={() => {
                picker.current?.click()
              }}
            >
              {text.imageChoose}
            </Button>
            <span id={chosenId} className="note-image-chosen">
              {file === null ? text.imageNone : text.imageChosen(file.name, text.bytes(file.size))}
            </span>
          </div>
        </div>
      ) : null}
      <Field label={text.imageAlt} hint={text.imageAltHint}>
        {(control) => (
          <input
            {...control}
            className="ui-input"
            type="text"
            autoComplete="off"
            value={alt}
            maxLength={300}
            onChange={(event) => {
              setAlt(event.currentTarget.value)
            }}
          />
        )}
      </Field>
      <div className="note-image-actions">
        {problem === null ? null : (
          <p id={problemId} className="note-image-problem" role="alert">
            {problem}
          </p>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            onOpenChange(false)
          }}
        >
          {text.imageCancel}
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          aria-describedby={problem === null ? undefined : problemId}
        >
          {mode === 'insert' ? text.imageInsert : text.imageSave}
        </Button>
      </div>
    </form>
  )
}
