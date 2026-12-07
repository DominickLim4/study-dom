import { check, type Update } from '@tauri-apps/plugin-updater'
import type { AppUpdates } from '@/platform/types'

// New versions of the installed app, through the shell's updater: it reads the latest release's
// manifest (the address and the public key are in tauri.conf.json), downloads the installer,
// refuses it unless its signature matches the app's key and the version it was signed for, and
// runs it. On Windows the app closes as the installer starts and the installer opens it again.

/** A look for a new version that takes longer than this counts as failed. */
const CHECK_TIMEOUT_MS = 30_000
/** So does a download: the notice must not wait forever on a stalled connection. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000

export function createTauriAppUpdates(): AppUpdates {
  // The plugin keeps each version found on the Rust side until it is let go.
  let held: Update | null = null
  return {
    async check() {
      const update = await check({ timeout: CHECK_TIMEOUT_MS })
      const before = held
      held = update
      if (before !== null) await before.close().catch(() => undefined)
      if (update === null) return null
      return {
        version: update.version,
        install: () => update.downloadAndInstall(undefined, { timeout: DOWNLOAD_TIMEOUT_MS }),
      }
    },
  }
}
