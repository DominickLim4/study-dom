import { FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { PickedVaultFolder, VaultFolder } from '@/platform/types'
import { useSession, useSessionSnapshot } from '@/session'
import { Button, ConfirmDialog, Notice, type ButtonVariant } from '@/ui'
import { folderFailureMessage, folderRefusal, settingsStrings } from './strings'
import './settings.css'

// On the computer the vault is an ordinary folder the person picks in the system's dialog: an
// empty folder becomes a new vault, a folder holding one opens it, anything else is refused
// before a single file is written. Where the platform keeps the vault itself, none of this shows.

const text = settingsStrings.vaultFolder
const data = settingsStrings.data

export interface ChooseVaultFolderProps {
  variant?: ButtonVariant
  label?: string
  /** Ask before an empty folder replaces the vault in use with a new, empty one. */
  confirmEmpty?: boolean
  /** Runs before an empty folder becomes a new vault (first steps, the opening). */
  beforeCreate?: () => Promise<void>
  /** Undoes beforeCreate when the new vault could not be made. */
  afterCreateFailed?: () => void
}

export function ChooseVaultFolder({
  variant = 'primary',
  label = text.choose,
  confirmEmpty = false,
  beforeCreate,
  afterCreateFailed,
}: ChooseVaultFolderProps) {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const folders = session.vaultFolders()
  const [picking, setPicking] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [empty, setEmpty] = useState<PickedVaultFolder | null>(null)
  if (folders === null) return null

  async function openFolder(folder: PickedVaultFolder) {
    const creating = folder.contents === 'empty'
    if (creating) await beforeCreate?.()
    const result = await session.useFolder(folder)
    setEmpty(null)
    if (result.ok) return
    if (creating) afterCreateFailed?.()
    setFailure(folderFailureMessage(result.failure))
  }

  async function pick(): Promise<PickedVaultFolder | null> {
    if (folders === null) return null
    setPicking(true)
    try {
      return await folders.pick()
    } catch {
      setFailure(text.pickFailed)
      return null
    } finally {
      setPicking(false)
    }
  }

  async function choose() {
    setFailure(null)
    const folder = await pick()
    if (folder === null || folders === null) return
    const refusal = folderRefusal(folder, folders.system)
    if (refusal !== null) {
      setFailure(refusal)
      return
    }
    if (confirmEmpty && folder.contents === 'empty') {
      setEmpty(folder)
      return
    }
    await openFolder(folder)
  }

  const working = task === 'creating'
  return (
    <div className="settings-import">
      <Button
        variant={variant}
        icon={<FolderOpen aria-hidden="true" />}
        busy={picking || (working && empty === null)}
        disabled={picking || task !== null}
        onClick={() => {
          void choose()
        }}
      >
        {picking ? text.choosing : label}
      </Button>
      {failure === null ? null : (
        <Notice tone="negative" role="alert">
          {failure}
        </Notice>
      )}
      <ConfirmDialog
        open={empty !== null}
        onOpenChange={(open) => {
          if (!open) setEmpty(null)
        }}
        tone="primary"
        title={text.emptyTitle}
        description={<p>{text.emptyBody(empty?.name ?? '')}</p>}
        confirmLabel={text.emptyAction}
        busy={working}
        onConfirm={() => {
          if (empty !== null) void openFolder(empty)
        }}
      />
    </div>
  )
}

/** Configurações › Dados on the computer: the folder in use, and switching to another. */
export function VaultFolderRow() {
  const session = useSession()
  const folders = session.vaultFolders()
  const [current, setCurrent] = useState<VaultFolder | null | 'reading' | 'unknown'>('reading')

  useEffect(() => {
    if (folders === null) return
    let live = true
    folders.current().then(
      (folder) => {
        if (live) setCurrent(folder)
      },
      () => {
        if (live) setCurrent('unknown')
      },
    )
    return () => {
      live = false
    }
  }, [folders])

  if (folders === null) return null
  return (
    <>
      <dl className="settings-facts">
        <div className="settings-fact-block">
          <dt>{data.folderLabel}</dt>
          <dd className="settings-folder">
            {current === 'reading' ? data.folderReading : null}
            {current === 'unknown' || current === null ? data.folderUnknown : null}
            {typeof current === 'object' && current !== null ? (
              <>
                <span className="settings-folder-name">{current.name}</span>
                <span className="settings-muted settings-fact-wrap">{current.path}</span>
              </>
            ) : null}
          </dd>
        </div>
      </dl>
      <ChooseVaultFolder variant="secondary" label={data.folderSwitch} confirmEmpty />
      <p className="settings-muted">{data.folderNote}</p>
    </>
  )
}
