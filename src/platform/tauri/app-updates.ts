import { invoke } from '@tauri-apps/api/core'
import { check, type Update } from '@tauri-apps/plugin-updater'
import type { AppUpdates, DesktopSystem } from '@/platform/types'

// New versions of the installed app, through the shell's updater: it reads the latest release's
// manifest (the address and the public key are in tauri.conf.json), downloads the new version,
// refuses it unless its signature matches the app's key and the version it was signed for, and
// puts it in place. On Windows the app closes as the installer starts and the installer opens it
// again; on a Mac the new app replaces this one in its folder, and this one opens it again when
// the page says so (after saving what was typed during the download).

/** A look for a new version that takes longer than this counts as failed. */
const CHECK_TIMEOUT_MS = 30_000
/** So does a download: the notice must not wait forever on a stalled connection. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000

/**
 * The plugin's answer when the latest release has no build for this computer: a release whose
 * build for one system failed is published for the other one alone. Nothing new for this one.
 */
const NO_BUILD_FOR_THIS_COMPUTER =
  /None of the fallback platforms .* were found|the platform `[^`]*` was not found/u

function messageOf(error: unknown): string {
  return typeof error === 'string' ? error : error instanceof Error ? error.message : ''
}

export function createTauriAppUpdates(system: DesktopSystem): AppUpdates {
  // The plugin keeps each version found on the Rust side until it is let go.
  let held: Update | null = null
  return {
    async check() {
      let update: Update | null
      try {
        update = await check({ timeout: CHECK_TIMEOUT_MS })
      } catch (error) {
        if (!NO_BUILD_FOR_THIS_COMPUTER.test(messageOf(error))) throw error
        update = null
      }
      const before = held
      held = update
      if (before !== null) await before.close().catch(() => undefined)
      if (update === null) return null
      return {
        version: update.version,
        async install() {
          await update.downloadAndInstall(undefined, { timeout: DOWNLOAD_TIMEOUT_MS })
        },
        async restart() {
          if (system === 'macos') await invoke('app_restart')
        },
      }
    },
  }
}
