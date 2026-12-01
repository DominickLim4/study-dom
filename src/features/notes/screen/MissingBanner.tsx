import { useState } from 'react'
import { Button, ConfirmDialog, Notice } from '@/ui'
import { notesStrings } from '@/features/notes/strings'

const text = notesStrings.missing

export interface MissingBannerProps {
  busy: boolean
  failure: string | null
  onSaveCopy: () => void
  onDiscard: () => void
}

/**
 * The note's file is gone while its unsaved text is still here, in the editor, which stays
 * editable: announced in the header without taking the focus, with the two ways out.
 */
export function MissingBanner({ busy, failure, onSaveCopy, onDiscard }: MissingBannerProps) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="note-banner">
      <Notice tone="warning" role="status" title={text.title}>
        <p>{text.body}</p>
        <div className="note-resolve-actions">
          <Button size="sm" variant="primary" busy={busy} onClick={onSaveCopy}>
            {text.saveCopy}
          </Button>
          <Button
            size="sm"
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
          <p className="note-banner-failure" role="alert">
            {failure}
          </p>
        )}
      </Notice>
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
