import { Check, CircleAlert, CircleDot, LoaderCircle, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Button, ConfirmDialog, Notice } from '@/ui'
import type { VaultPath } from '@/platform/types'
import type { BufferView, FileBuffer } from '@/features/problems/buffer/file-buffer'
import { problemsStrings } from '@/features/problems/strings'

const text = problemsStrings
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

function nameOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** The save state of a file, as a quiet line: saved, to save, saving, or what needs the person. */
export function SaveState({ view, label }: { view: BufferView; label?: string }) {
  const { status } = view
  let message: string
  let tone: 'quiet' | 'busy' | 'attention' = 'quiet'
  let icon = <Check aria-hidden="true" />
  switch (status.kind) {
    case 'saved':
      message =
        view.savedAt === null ? text.save.saved : text.save.savedAt(time.format(view.savedAt))
      break
    case 'dirty':
      message = text.save.dirty
      icon = <CircleDot aria-hidden="true" />
      break
    case 'saving':
      message = text.save.saving
      tone = 'busy'
      icon = <LoaderCircle aria-hidden="true" />
      break
    case 'conflict':
      message = text.save.conflict
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
    case 'missing':
      message = text.save.missing
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
    case 'error':
      message = text.save.error
      tone = 'attention'
      icon = <CircleAlert aria-hidden="true" />
      break
  }
  const detail =
    status.kind === 'error'
      ? text.save.errorDetail(status.code)
      : !view.unsaved
        ? null
        : view.draft.kind === 'failed'
          ? text.save.draftFailed
          : view.draft.kind === 'too-large'
            ? text.save.draftTooLarge
            : null
  return (
    <p className="prob-save" data-tone={tone} data-state={status.kind} title={detail ?? undefined}>
      {icon}
      <span>{label === undefined ? message : `${label}: ${message}`}</span>
      {detail === null ? null : (
        <span className="prob-save-warning">
          <ShieldAlert aria-hidden="true" />
          <span className="ui-visually-hidden">{detail}</span>
        </span>
      )}
    </p>
  )
}

/**
 * What a conflict or a missing file asks of the person, under the header: the three ways out of
 * a conflict, or saving a copy of a file that is gone. The editor stays usable meanwhile.
 */
export function FileBanner({
  buffer,
  view,
  kind,
  announce,
  onCopy,
}: {
  buffer: FileBuffer
  view: BufferView
  kind: 'solution' | 'tests'
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** A copy was written (keep both, or save a copy of a file that is gone). */
  onCopy?: (path: VaultPath) => void
}) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const name = nameOf(view.path)
  const { status } = view

  const act = (work: () => Promise<void>) => {
    setBusy(true)
    setFailure(null)
    work().then(
      () => {
        setBusy(false)
      },
      () => {
        setBusy(false)
        setFailure(text.conflict.failed)
      },
    )
  }

  const keepBoth = () => {
    act(async () => {
      const copy = await buffer.keepBoth()
      if (copy === null) return
      announce(text.conflict.keptBoth(nameOf(copy)), 'positive')
      onCopy?.(copy)
    })
  }

  if (status.kind === 'conflict') {
    return (
      <div className="prob-banner">
        <Notice
          tone="warning"
          role="status"
          title={kind === 'solution' ? text.conflict.solutionTitle(name) : text.conflict.testsTitle}
        >
          <p>{text.conflict.body}</p>
          <div className="prob-banner-actions">
            <Button
              size="sm"
              variant="primary"
              busy={busy}
              onClick={() => {
                act(() => buffer.keepMine())
              }}
            >
              {text.conflict.keepMine}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setConfirming(true)
              }}
            >
              {text.conflict.takeTheirs}
            </Button>
            <Button size="sm" disabled={busy} onClick={keepBoth}>
              {text.conflict.keepBoth}
            </Button>
          </div>
          {failure === null ? null : (
            <p className="prob-failure" role="alert">
              {failure}
            </p>
          )}
        </Notice>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={text.conflict.takeTheirsTitle}
          description={text.conflict.takeTheirsBody}
          confirmLabel={text.conflict.takeTheirs}
          onConfirm={() => {
            setConfirming(false)
            void buffer.takeTheirs()
          }}
        />
      </div>
    )
  }

  if (status.kind === 'missing') {
    return (
      <div className="prob-banner">
        <Notice
          tone="warning"
          role="status"
          title={
            kind === 'solution' ? text.conflict.missingSolution(name) : text.conflict.missingTests
          }
        >
          <p>{view.unsaved ? text.conflict.missingBody : text.conflict.missingClean}</p>
          {view.unsaved ? (
            <div className="prob-banner-actions">
              <Button size="sm" variant="primary" busy={busy} onClick={keepBoth}>
                {text.conflict.saveCopy}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  buffer.discard()
                }}
              >
                {text.conflict.discard}
              </Button>
            </div>
          ) : null}
          {failure === null ? null : (
            <p className="prob-failure" role="alert">
              {failure}
            </p>
          )}
        </Notice>
      </div>
    )
  }
  return null
}
