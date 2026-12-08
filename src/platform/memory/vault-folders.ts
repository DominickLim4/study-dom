import {
  VaultFsError,
  isUsableFolder,
  type DesktopSystem,
  type PickedVaultFolder,
  type StagedVault,
  type VaultFS,
  type VaultFolder,
  type VaultFolderContents,
  type VaultFolders,
  type VaultPath,
} from '@/platform/types'

/** The folders of a pretend computer, for tests of the desktop flows. */
export interface MemoryVaultFolders extends VaultFolders {
  /**
   * What the next pick() answers: that folder (made empty if new), or null as a cancel. A
   * `refused` kind stands for a folder the real dialog would report as such (a whole drive, a
   * link to another folder).
   */
  nextPick(name: string | null, refused?: 'drive' | 'system' | 'unusable'): void
  /** A folder's files, as another program sees them; made empty if new. */
  folder(name: string): VaultFS
  /** The folder goes away (moved, or the Drive is not running). */
  lose(name: string): void
  /** For the platform: the vault in the folder in use (see Platform.restoreVault). */
  restore(): Promise<VaultFS | null>
}

interface Handle {
  fs: VaultFS
  retire(): void
}

/** A handle that stops answering once retired, and tells its watchers the vault went away. */
function retirable(fs: VaultFS): Handle {
  let retired = false
  const watchers = new Set<(paths: VaultPath[]) => void>()
  const live = <T>(operation: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve) => {
      if (retired) throw new VaultFsError('unavailable', undefined, { detail: 'not in use' })
      resolve(operation())
    })
  return {
    fs: {
      list: (dir, opts) => live(() => fs.list(dir, opts)),
      stat: (path) => live(() => fs.stat(path)),
      readText: (path) => live(() => fs.readText(path)),
      readBytes: (path) => live(() => fs.readBytes(path)),
      write: (path, data, opts) => live(() => fs.write(path, data, opts)),
      rename: (from, to) => live(() => fs.rename(from, to)),
      remove: (path) => live(() => fs.remove(path)),
      watch(onChange) {
        const stop = fs.watch(onChange)
        watchers.add(onChange)
        return () => {
          stop()
          watchers.delete(onChange)
        }
      },
    },
    retire() {
      if (retired) return
      retired = true
      for (const watcher of watchers) {
        queueMicrotask(() => {
          watcher([''])
        })
      }
    },
  }
}

async function contentsOf(fs: VaultFS): Promise<VaultFolderContents> {
  if ((await fs.list('')).length === 0) return 'empty'
  return (await fs.stat('.studydom/vault.json')) === null ? 'other' : 'vault'
}

export function createMemoryVaultFolders(
  makeFs: () => VaultFS,
  system: DesktopSystem = 'windows',
): MemoryVaultFolders {
  const folders = new Map<string, VaultFS>()
  const lost = new Set<string>()
  let pickNext: string | null = null
  let pickRefused: 'drive' | 'system' | 'unusable' | undefined
  let current: string | null = null
  /** Handles given out for the folder in use; retired when another folder takes its place. */
  let active: Handle[] = []

  const folder = (name: string): VaultFS => {
    lost.delete(name)
    let fs = folders.get(name)
    if (fs === undefined) {
      fs = makeFs()
      folders.set(name, fs)
    }
    return fs
  }
  const describe = (name: string): VaultFolder => ({ path: `C:\\Pastas\\${name}`, name })

  return {
    system,
    nextPick(name, refused) {
      pickNext = name
      pickRefused = refused
    },
    folder,
    lose(name) {
      lost.add(name)
      folders.delete(name)
    },
    current: () => Promise.resolve(current === null ? null : describe(current)),
    async pick(): Promise<PickedVaultFolder | null> {
      if (pickNext === null) return null
      const name = pickNext
      if (pickRefused !== undefined) return { ...describe(name), contents: pickRefused }
      return { ...describe(name), contents: await contentsOf(folder(name)) }
    },
    async stage(picked): Promise<StagedVault> {
      const name = picked.name
      if (!isUsableFolder(picked.contents) || (await contentsOf(folder(name))) === 'other') {
        throw new VaultFsError('exists', undefined, { detail: 'the folder holds other files' })
      }
      const handle = retirable(folder(name))
      let state: 'staging' | 'committed' | 'discarded' = 'staging'
      return {
        fs: handle.fs,
        commit() {
          if (state === 'committed') return Promise.resolve()
          if (state === 'discarded' || lost.has(name)) {
            return Promise.reject(new VaultFsError('unavailable', undefined))
          }
          state = 'committed'
          if (current !== name) {
            for (const old of active) old.retire()
            active = [handle]
          }
          current = name
          return Promise.resolve()
        },
        discard() {
          if (state === 'staging') {
            state = 'discarded'
            handle.retire()
          }
          return Promise.resolve()
        },
      }
    },
    restore() {
      if (current === null) return Promise.resolve(null)
      if (lost.has(current)) {
        return Promise.reject(
          new VaultFsError('not-found', undefined, { detail: 'the vault folder is missing' }),
        )
      }
      const handle = retirable(folder(current))
      active.push(handle)
      return Promise.resolve(handle.fs)
    },
  }
}
