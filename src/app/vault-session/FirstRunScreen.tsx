import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ChooseVaultFolder, ImportVault } from '@/features/settings'
import type { LocalStore } from '@/platform/types'
import { useSession, useSessionSnapshot } from '@/session'
import { Button, Notice, Panel } from '@/ui'
import { FIRST_STEPS_KEY } from '@/app/start/FirstSteps'
import { loadGuidesOn, setOpeningShown } from '@/app/guides/guides'
import { OPENING_KEY } from '@/app/opening/opening-state'
import { strings } from '@/app/strings'
import { SetupFrame } from './SetupFrame'

const text = strings.firstRun

/** Before a new vault exists: what Início and the opening show once it does. */
async function prepareNewVault(local: LocalStore): Promise<void> {
  // Asked for before the vault exists: Início, which opens as soon as it does, shows the first
  // steps. A device that does not answer only means no first steps.
  await local.set(FIRST_STEPS_KEY, 'pending').catch(() => undefined)
  // The opening plays once the vault is open. Said to be on screen from now: a guided tour of
  // Início, which opens with the vault, must not start in the moment before the opening shows
  // (the opening says otherwise if, after all, it does not play).
  await local.set(OPENING_KEY, 'pending').catch(() => undefined)
  if (await loadGuidesOn(local)) setOpeningShown(true)
}

/** The new vault could not be made after all. */
function undoNewVault(local: LocalStore): void {
  local.delete(FIRST_STEPS_KEY).catch(() => undefined)
  local.delete(OPENING_KEY).catch(() => undefined)
  setOpeningShown(false)
}

function useHeadingFocus() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return heading
}

/**
 * Storage works and holds no vault: create one here, or bring one in from an export. On the
 * computer, where the vault is a folder, the person picks that folder instead.
 */
export function FirstRunScreen({ local }: { local: LocalStore }) {
  const session = useSession()
  return session.vaultFolders() === null ? (
    <BrowserFirstRun local={local} />
  ) : (
    <FolderFirstRun local={local} />
  )
}

function FolderFirstRun({ local }: { local: LocalStore }) {
  const heading = useHeadingFocus()
  const folder = strings.firstRunFolder
  return (
    <SetupFrame>
      <div className="setup">
        <header className="setup-header">
          <h1 ref={heading} tabIndex={-1}>
            {folder.title}
          </h1>
          <p>{folder.lead}</p>
        </header>
        <div className="setup-choices">
          <Panel title={folder.chooseTitle}>
            <p className="setup-muted">{folder.chooseText}</p>
            <div className="setup-action">
              <ChooseVaultFolder
                beforeCreate={() => prepareNewVault(local)}
                afterCreateFailed={() => {
                  undoNewVault(local)
                }}
              />
            </div>
          </Panel>
          <Panel title={folder.importTitle}>
            <p className="setup-muted">{folder.importText}</p>
            <ImportVault />
          </Panel>
        </div>
        <Notice tone="neutral" role="none">
          {folder.caution}
        </Notice>
      </div>
    </SetupFrame>
  )
}

function BrowserFirstRun({ local }: { local: LocalStore }) {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const [failure, setFailure] = useState<string | null>(null)
  const heading = useHeadingFocus()

  async function create() {
    setFailure(null)
    await prepareNewVault(local)
    const result = await session.create()
    if (!result.ok) {
      undoNewVault(local)
      const reason =
        result.failure.kind === 'storage' && result.failure.code === 'quota'
          ? 'não há espaço livre neste navegador.'
          : result.failure.kind === 'storage'
            ? `o navegador recusou a gravação (${result.failure.code}).`
            : result.failure.kind === 'unexpected'
              ? result.failure.detail
              : 'tente de novo.'
      setFailure(text.createFailed(reason))
    }
  }

  return (
    <SetupFrame>
      <div className="setup">
        <header className="setup-header">
          <h1 ref={heading} tabIndex={-1}>
            {text.title}
          </h1>
          <p>{text.lead}</p>
        </header>
        <div className="setup-choices">
          <Panel title={text.createTitle}>
            <p className="setup-muted">{text.createText}</p>
            <div className="setup-action">
              <Button
                variant="primary"
                icon={<Plus aria-hidden="true" />}
                busy={task === 'creating'}
                disabled={task !== null}
                onClick={() => {
                  void create()
                }}
              >
                {text.createAction}
              </Button>
            </div>
            {failure === null ? null : (
              <Notice tone="negative" role="alert">
                {failure}
              </Notice>
            )}
          </Panel>
          <Panel title={text.importTitle}>
            <p className="setup-muted">{text.importText}</p>
            <ImportVault />
          </Panel>
        </div>
        <Notice tone="warning" role="none">
          {text.caution}
        </Notice>
      </div>
    </SetupFrame>
  )
}
