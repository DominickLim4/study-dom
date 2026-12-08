import { invoke } from '@tauri-apps/api/core'
import { z } from 'zod'
import { createIndexedDbLocalStore } from '@/platform/opfs/local-store'
import { createWebRecoveryPage, type WebRecoveryPage } from '@/platform/opfs/recovery-store'
import {
  VaultFsError,
  isUsableFolder,
  isVaultFsError,
  type PickedVaultFolder,
  type Platform,
  type StagedVault,
  type VaultFS,
  type VaultFolder,
  type VaultFolders,
} from '@/platform/types'
import { createTauriAppUpdates } from './app-updates'
import { createFolderVaultFS, type FolderVaultFS } from './folder-vault'
import { createTauriShell, currentSystem } from './shell'
import { createTauriDisk } from './tauri-disk'

// The desktop platform. The vault is an ordinary folder the person picks in the system's dialog;
// which folder it is lives in the app's data folder, kept by the Rust side, which also lets the
// web view reach that folder and nothing else. Device state (theme, layout) and drafts not saved
// yet stay in the web view's own storage, which lives in the app's data folder too.

const NAMESPACE = 'study-dom'

const folderSchema = z.object({ path: z.string().min(1), name: z.string() })
const pickedSchema = folderSchema.extend({
  contents: z.enum(['empty', 'vault', 'other', 'drive', 'system', 'unusable']),
})

async function currentFolder(): Promise<VaultFolder | null> {
  return folderSchema.nullable().parse(await invoke('vault_folder_current'))
}

export function createTauriPlatform(): Platform {
  const system = currentSystem()
  const disk = createTauriDisk(system)
  /** Handles on the folder in use; retired when another folder takes its place. */
  let active: FolderVaultFS[] = []
  let recoveryPage: WebRecoveryPage | null = null

  function stage(folder: PickedVaultFolder): Promise<StagedVault> {
    if (!isUsableFolder(folder.contents)) {
      return Promise.reject(
        new VaultFsError('exists', undefined, { detail: 'the folder cannot hold a vault' }),
      )
    }
    const fs = createFolderVaultFS(disk, folder.path)
    let state: 'staging' | 'committed' | 'discarded' = 'staging'
    return Promise.resolve({
      fs,
      async commit() {
        if (state === 'committed') return
        if (state === 'discarded') throw new VaultFsError('unavailable', undefined)
        // The Rust side accepts only a folder picked in its dialog during this run, holding a vault.
        const restart = z.boolean().parse(await invoke('vault_folder_use', { path: folder.path }))
        state = 'committed'
        for (const old of active) if (old !== fs) old.retire()
        active = [fs]
        // The previous folder leaves the file system scope only when the app starts again.
        if (restart) await invoke('app_restart')
      },
      discard() {
        // Nothing in a person's folder is deleted: what a failed import wrote, it removed itself.
        if (state === 'staging') {
          state = 'discarded'
          fs.retire()
        }
        return Promise.resolve()
      },
    })
  }

  const vaultFolders: VaultFolders = {
    system,
    current: currentFolder,
    async pick() {
      return pickedSchema.nullable().parse(await invoke('vault_folder_pick'))
    },
    stage,
  }

  async function restoreVault(): Promise<VaultFS | null> {
    const folder = await currentFolder()
    if (folder === null) return null
    // A folder that was missing when the app started (the Drive mounts its drive later) or that
    // came back is let in again by the shell, after its checks; it answers whether it is there.
    await invoke('vault_folder_reopen').catch(() => false)
    const fs = createFolderVaultFS(disk, folder.path)
    try {
      await fs.stat('')
    } catch (error) {
      if (!isVaultFsError(error, 'unavailable')) throw error
      throw new VaultFsError('not-found', undefined, {
        detail: 'the vault folder cannot be found',
        cause: error,
      })
    }
    active.push(fs)
    // Temporary files of writes the app never finished (it closed, the computer turned off).
    void fs.removeStaleTemporaries().catch(() => undefined)
    return fs
  }

  return {
    kind: 'desktop',
    local: createIndexedDbLocalStore(`${NAMESPACE}-local`),
    // The vault already is a folder of the computer: no copies into another one from here.
    backupFolders: null,
    vaultFolders,
    updates: createTauriAppUpdates(system),
    desktop: createTauriShell(system),
    restoreVault,
    stageVault: () =>
      Promise.reject(
        new VaultFsError('unavailable', undefined, {
          detail: 'on the computer a vault is staged in a folder the person picks',
        }),
      ),
    recovery: (vaultId) =>
      (recoveryPage ??= createWebRecoveryPage({ namespace: NAMESPACE })).recovery(vaultId),
    storage: {
      // Files on the person's disk: nothing evicts them.
      persisted: () => Promise.resolve(true),
      requestPersist: () => Promise.resolve(true),
      estimate: () => Promise.resolve(null),
    },
  }
}
