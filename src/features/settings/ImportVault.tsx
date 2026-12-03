import { Upload } from 'lucide-react'
import { useImperativeHandle, useRef, useState, type ChangeEvent, type Ref } from 'react'
import { useSession, useSessionSnapshot } from '@/session'
import { Button, ConfirmDialog, Notice, type ButtonVariant } from '@/ui'
import { formatBytes, formatCount, formatDate } from './format'
import { importFailureMessage, settingsStrings } from './strings'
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

/** Pick a .zip, see what it holds, confirm, replace the vault. Nothing is written before the confirmation. */
export function ImportVault({ variant = 'secondary', hideButton = false, ref }: ImportVaultProps) {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [outcome, setOutcome] = useState<Outcome>(null)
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

  async function confirm() {
    if (pending === null) return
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
          if (!open) setPending(null)
        }}
        title={text.confirmTitle}
        description={<p>{text.confirmBody}</p>}
        confirmLabel={importing ? text.importing : text.confirmAction}
        busy={importing}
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
        {importing ? <p className="settings-muted">{text.busyNote}</p> : null}
      </ConfirmDialog>
    </div>
  )
}
