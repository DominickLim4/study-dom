import { Button } from '@/ui'
import { offlineSettingsStrings } from './offline-strings'

const text = offlineSettingsStrings

/** The installed app's updates, as the app gives them to Configurações › Sobre. */
export interface AppUpdateControls {
  /** The last look for a new version: never, under way, answered, or without an answer. */
  check: 'idle' | 'checking' | 'done' | 'failed'
  /** The newer version found, and how far its installation went. */
  found: {
    version: string
    step: 'available' | 'installing' | 'blocked' | 'failed' | 'installed'
  } | null
  checkNow: () => void
  apply: () => void
}

/** Configurações › Sobre on the computer: looks for a new version, and installs the one found. */
export function AppUpdateStatus({ controls }: { controls: AppUpdateControls }) {
  const { check, found } = controls
  const checking = check === 'checking'
  if (found === null) {
    const message =
      check === 'checking'
        ? text.appUpdate.checking
        : check === 'done'
          ? text.update.current
          : check === 'failed'
            ? text.appUpdate.checkFailed
            : ''
    return (
      <>
        <p className="settings-muted" role="status">
          {message}
        </p>
        <Button busy={checking} disabled={checking} onClick={controls.checkNow}>
          {check === 'failed' ? text.appUpdate.retry : text.appUpdate.look}
        </Button>
      </>
    )
  }
  const message =
    found.step === 'available'
      ? text.update.available(found.version)
      : found.step === 'installing'
        ? text.update.applying
        : found.step === 'blocked'
          ? text.update.blocked
          : found.step === 'installed'
            ? text.appUpdate.installedUnsaved(found.version)
            : text.appUpdate.installFailed(found.version)
  // A failed installation looks again before it tries again.
  const busy = found.step === 'installing' || (found.step === 'failed' && checking)
  return (
    <>
      <p role="status">{message}</p>
      <Button variant="primary" busy={busy} disabled={busy} onClick={controls.apply}>
        {found.step === 'failed' || found.step === 'installed'
          ? text.appUpdate.retry
          : text.update.action}
      </Button>
    </>
  )
}
