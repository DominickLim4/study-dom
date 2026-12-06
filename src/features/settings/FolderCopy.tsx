import { FolderDown, FolderOpen, FolderX } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  useFolderBackup,
  type FolderBackup,
  type FolderBackupSnapshot,
  type FolderCopyResult,
} from '@/session'
import { Button, MenuItem, MoreMenu, Notice, SegmentedControl, type SegmentedOption } from '@/ui'
import { backupFileName, type BackupFrequency } from '@/vault'
import { formatDateTime } from './format'
import { folderCopyStrings as text } from './folder-copy-strings'
import { SettingRow } from './SettingRow'

type Outcome = { ok: boolean; message: string } | null

const frequencies: readonly SegmentedOption<BackupFrequency>[] = [
  { value: 'weekly', label: text.weekly },
  { value: 'daily', label: text.daily },
]

/** What to say after an action; a folder that is gone or refused is told by AccessNotice instead. */
function outcomeOf(result: FolderCopyResult): Outcome {
  if (result.ok) return { ok: true, message: text.copied(result.folderName, result.fileName) }
  switch (result.reason) {
    case 'cancelled':
    case 'off':
    case 'missing':
    case 'denied':
      return null
    case 'busy':
      return { ok: false, message: text.busy }
    default:
      return { ok: false, message: text.problems[result.reason] }
  }
}

/**
 * Configurações › Dados › Cópia automática: a folder of the computer that gets a copy of the vault
 * every day or week (Chrome, Edge). Elsewhere, a plain sentence that it cannot be done here.
 * Without the app's FolderBackupProvider (tests, development pages) the row is left out.
 */
export function FolderCopy() {
  const folderBackup = useFolderBackup()
  if (folderBackup === null) return null
  return (
    <SettingRow title={text.title} text={text.text}>
      <FolderCopyPanel backup={folderBackup.backup} snapshot={folderBackup.snapshot} />
    </SettingRow>
  )
}

function FolderCopyPanel({
  backup,
  snapshot,
}: {
  backup: FolderBackup
  snapshot: FolderBackupSnapshot
}) {
  // The browser's answer may have changed since the app last looked (a folder moved, a permission
  // taken back): read it again whenever the screen opens. Reading never copies nor asks.
  useEffect(() => {
    void backup.refresh()
  }, [backup])
  const [outcome, setOutcome] = useState<Outcome>(null)
  const [acting, setActing] = useState(false)

  // Each action starts in the click itself: the browser asks the person only in answer to one.
  function act(action: () => Promise<FolderCopyResult>) {
    setOutcome(null)
    setActing(true)
    action()
      .then((result) => {
        setOutcome(outcomeOf(result))
      })
      .catch(() => {
        setOutcome({ ok: false, message: text.problems.unexpected })
      })
      .finally(() => {
        setActing(false)
      })
  }

  const choose = () => {
    act(() => backup.choose())
  }

  if (snapshot.status === 'unsupported') return <p>{text.unsupported}</p>
  if (snapshot.status === 'waiting') return <p>{text.waiting}</p>

  const result =
    outcome === null ? null : (
      <Notice tone={outcome.ok ? 'positive' : 'negative'} role={outcome.ok ? 'status' : 'alert'}>
        {outcome.message}
      </Notice>
    )

  if (snapshot.status === 'off') {
    return (
      <>
        <p>{text.offBody}</p>
        <Button
          variant="secondary"
          icon={<FolderOpen aria-hidden="true" />}
          busy={acting}
          disabled={acting}
          onClick={choose}
        >
          {text.choose}
        </Button>
        {result}
      </>
    )
  }

  const busy = acting || snapshot.copying
  return (
    <>
      <dl className="settings-facts">
        <div>
          <dt>{text.folder}</dt>
          <dd className="settings-fact-wrap">{snapshot.folderName}</dd>
        </div>
        <div>
          <dt>{text.frequency}</dt>
          <dd>
            <SegmentedControl
              label={text.frequencyLabel}
              value={snapshot.frequency}
              options={frequencies}
              onValueChange={(next) => {
                void backup.setFrequency(next)
              }}
            />
          </dd>
        </div>
        <div>
          <dt>{text.lastCopy}</dt>
          <dd className="ui-num">
            {snapshot.lastCopyAt === null ? text.noCopy : formatDateTime(snapshot.lastCopyAt)}
          </dd>
        </div>
      </dl>
      <p className="settings-muted">{text.names(backupFileName(snapshot.vaultId, new Date()))}</p>
      <AccessNotice
        snapshot={snapshot}
        busy={busy}
        onAllow={() => {
          act(() => backup.copyNow())
        }}
        onChoose={choose}
      />
      {result === null && snapshot.access === 'granted' && snapshot.problem !== null ? (
        <Notice tone="negative" role="none">
          {text.problems[snapshot.problem]}
        </Notice>
      ) : null}
      <div className="settings-actions">
        <Button
          variant="secondary"
          icon={<FolderDown aria-hidden="true" />}
          busy={busy}
          disabled={busy}
          onClick={() => {
            act(() => backup.copyNow())
          }}
        >
          {text.copyNow}
        </Button>
        <MoreMenu label={text.more}>
          <MenuItem icon={<FolderOpen aria-hidden="true" />} disabled={busy} onSelect={choose}>
            {text.chooseOther}
          </MenuItem>
          <MenuItem
            icon={<FolderX aria-hidden="true" />}
            disabled={busy}
            onSelect={() => {
              void backup.stop().then(() => {
                setOutcome({ ok: true, message: text.stopped })
              })
            }}
          >
            {text.stop}
          </MenuItem>
        </MoreMenu>
      </div>
      {result}
    </>
  )
}

/** What the browser lets the app do with the folder, when that is not "everything". */
function AccessNotice({
  snapshot,
  busy,
  onAllow,
  onChoose,
}: {
  snapshot: Extract<FolderBackupSnapshot, { status: 'on' }>
  busy: boolean
  onAllow: () => void
  onChoose: () => void
}) {
  switch (snapshot.access) {
    case 'granted':
      return null
    case 'prompt':
      return (
        <Notice
          tone="warning"
          role="status"
          action={
            <Button size="sm" variant="secondary" disabled={busy} onClick={onAllow}>
              {text.allow}
            </Button>
          }
        >
          {text.prompt(snapshot.folderName)}
        </Notice>
      )
    case 'denied':
      return (
        <Notice
          tone="negative"
          role="status"
          action={
            <Button size="sm" variant="secondary" disabled={busy} onClick={onChoose}>
              {text.chooseAgain}
            </Button>
          }
        >
          {text.denied(snapshot.folderName)}
        </Notice>
      )
    case 'missing':
      return (
        <Notice
          tone="negative"
          role="status"
          action={
            <Button size="sm" variant="secondary" disabled={busy} onClick={onChoose}>
              {text.missingAction}
            </Button>
          }
        >
          {text.missing(snapshot.folderName)}
        </Notice>
      )
  }
}
