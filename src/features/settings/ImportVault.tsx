import { Upload } from 'lucide-react'
import { useImperativeHandle, useRef, useState, type ChangeEvent, type Ref } from 'react'
import { useSession, useSessionSnapshot } from '@/session'
import { Button, ConfirmDialog, Notice, type ButtonVariant } from '@/ui'
import { formatBytes, formatCount, formatDate } from './format'
import {
  folderFailureMessage,
  folderRefusal,
  importFailureMessage,
  settingsStrings,
} from './strings'
import './settings.css'

const text = settingsStrings.import

interface Pending {
  fileName: string
  bytes: Uint8Array
  fileCount: number
  totalBytes: number
  createdAt: string
}

type Outcome = { tone: 'positive' | 'negative'; message: string } | null

/** Opens the file picker from elsewhere (an item of a "⋯" menu). */
export interface ImportVaultHandle {
  open: () => void
}

export interface ImportVaultProps {
  variant?: ButtonVariant
  /** Without its own button: something else opens the picker through `ref`. */
  hideButton?: boolean
  ref?: Ref<ImportVaultHandle>
}

/**
 * Pick a .zip, see what it holds, confirm, replace the vault. Nothing is written before the
 * confirmation. On the computer nothing is replaced: the copy goes into an empty folder the person
 * picks after confirming, which becomes the folder in use.
 */
export function ImportVault({ variant = 'secondary', hideButton = false, ref }: ImportVaultProps) {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [outcome, setOutcome] = useState<Outcome>(null)
  /** On the computer: why the folder picked could not take the copy (the dialog stays open). */
  const [folderProblem, setFolderProblem] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const folders = session.vaultFolders()
  const importing = task === 'importing'
  useImperativeHandle(ref, () => ({ open: () => input.current?.click() }), [])

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file === undefined) return
    setOutcome(null)
    setReading(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const inspected = await session.inspect(bytes)
      if (!inspected.ok) {
        setOutcome({ tone: 'negative', message: importFailureMessage(inspected.failure) })
      } else if (!inspected.report.ok) {
        setOutcome({
          tone: 'negative',
          message: importFailureMessage({ kind: 'archive', problem: inspected.report.problem }),
        })
      } else {
        setPending({
          fileName: file.name,
          bytes,
          fileCount: inspected.report.fileCount,
          totalBytes: inspected.report.totalBytes,
          createdAt: inspected.report.info.createdAt,
        })
      }
    } catch {
      setOutcome({ tone: 'negative', message: text.readFailed })
    } finally {
      setReading(false)
    }
  }

  function finish(result: Awaited<ReturnType<typeof session.importArchive>>, fileCount: number) {
    setPending(null)
    setFolderProblem(null)
    setOutcome(
      result.ok
        ? { tone: 'positive', message: text.done(formatCount(fileCount, 'arquivo', 'arquivos')) }
        : { tone: 'negative', message: folderFailureMessage(result.failure) },
    )
  }

  async function confirmIntoFolder(chosen: Pending) {
    if (folders === null) return
    setFolderProblem(null)
    setPicking(true)
    let folder
    try {
      folder = await folders.pick()
    } catch {
      setFolderProblem(settingsStrings.vaultFolder.pickFailed)
      return
    } finally {
      setPicking(false)
    }
    if (folder === null) return
    if (folder.contents !== 'empty') {
      setFolderProblem(
        folder.contents === 'drive' ||
          folder.contents === 'system' ||
          folder.contents === 'unusable'
          ? folderRefusal(folder, folders.system)
          : text.folder.notEmpty(folder.name),
      )
      return
    }
    finish(await session.importArchiveToFolder(folder, chosen.bytes), chosen.fileCount)
  }

  async function confirm() {
    if (pending === null) return
    if (folders !== null) {
      await confirmIntoFolder(pending)
      return
    }
    const result = await session.importArchive(pending.bytes)
    const fileCount = pending.fileCount
    setPending(null)
    setOutcome(
      result.ok
        ? {
            tone: 'positive',
            message: text.done(formatCount(fileCount, 'arquivo', 'arquivos')),
          }
        : { tone: 'negative', message: importFailureMessage(result.failure) },
    )
  }

  return (
    <div className="settings-import">
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="ui-visually-hidden"
        tabIndex={-1}
        aria-label={text.fileLabel}
        onChange={(event) => {
          void onFile(event)
        }}
      />
      {hideButton ? null : (
        <Button
          variant={variant}
          icon={<Upload aria-hidden="true" />}
          busy={reading}
          disabled={task !== null}
          onClick={() => input.current?.click()}
        >
          {reading ? text.reading : text.action}
        </Button>
      )}
      {outcome === null ? null : (
        <Notice tone={outcome.tone} role={outcome.tone === 'negative' ? 'alert' : 'status'}>
          {outcome.message}
        </Notice>
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (picking) return
          if (!open) {
            setPending(null)
            setFolderProblem(null)
          }
        }}
        {...(folders === null ? {} : { tone: 'primary' as const })}
        title={folders === null ? text.confirmTitle : text.folder.confirmTitle}
        description={<p>{folders === null ? text.confirmBody : text.folder.confirmBody}</p>}
        confirmLabel={
          importing
            ? text.importing
            : folders === null
              ? text.confirmAction
              : text.folder.confirmAction
        }
        busy={importing || picking}
        onConfirm={() => {
          void confirm()
        }}
      >
        {pending === null ? null : (
          <dl className="settings-facts settings-facts--dialog">
            <div>
              <dt>{text.file}</dt>
              <dd className="settings-fact-wrap">{pending.fileName}</dd>
            </div>
            <div>
              <dt>{text.contents}</dt>
              <dd className="ui-num">
                {formatCount(pending.fileCount, 'arquivo', 'arquivos')},{' '}
                {formatBytes(pending.totalBytes)}
              </dd>
            </div>
            <div>
              <dt>{text.createdAt}</dt>
              <dd>{formatDate(new Date(pending.createdAt))}</dd>
            </div>
          </dl>
        )}
        {folderProblem === null ? null : (
          <Notice tone="negative" role="alert">
            {folderProblem}
          </Notice>
        )}
        {importing ? (
          <p className="settings-muted">
            {folders === null ? text.busyNote : text.folder.busyNote}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}
