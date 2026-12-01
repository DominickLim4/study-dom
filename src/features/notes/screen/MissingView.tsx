import { FileX } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, Notice } from '@/ui'
import { notesStrings } from '@/features/notes/strings'

const text = notesStrings.missing

export interface MissingViewProps {
  /** The unsaved text, as it would be saved. */
  mine: string
  busy: boolean
  failure: string | null
  onSaveCopy: () => void
  onDiscard: () => void
}

/** The note's file is gone; its unsaved text is still here, to keep in a copy or to drop. */
export function MissingView({ mine, busy, failure, onSaveCopy, onDiscard }: MissingViewProps) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="note-resolve" data-kind="missing">
      <div className="note-resolve-head" role="alert">
        <FileX className="note-resolve-icon" aria-hidden="true" />
        <div>
          <p className="note-resolve-title">{text.title}</p>
          <p className="note-resolve-body">{text.body}</p>
        </div>
      </div>
      <div className="note-resolve-actions">
        <Button variant="primary" busy={busy} onClick={onSaveCopy}>
          {text.saveCopy}
        </Button>
        <Button
          variant="ghost"
          className="note-danger-text"
          disabled={busy}
          onClick={() => {
            setConfirming(true)
          }}
        >
          {text.discard}
        </Button>
      </div>
      {failure === null ? null : (
        <Notice tone="negative" role="alert">
          {failure}
        </Notice>
      )}
      <pre
        className="note-version-text note-missing-text"
        tabIndex={0}
        aria-label={notesStrings.conflict.mine}
      >
        {mine}
      </pre>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={text.discardTitle}
        description={text.discardBody}
        confirmLabel={text.discardConfirm}
        onConfirm={() => {
          setConfirming(false)
          onDiscard()
        }}
      />
    </div>
  )
}
