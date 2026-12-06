import { assertPlainFileName } from '@/platform/folder-names'
import {
  VaultFsError,
  type BackupFolder,
  type BackupFolders,
  type FolderAccess,
  type VaultFsErrorCode,
} from '@/platform/types'

type Node = { kind: 'file'; bytes: Uint8Array } | { kind: 'dir' }

/** A folder of the computer, kept in memory, with the knobs tests need. */
export interface MemoryBackupFolder extends BackupFolder {
  /** Puts files (text) or folders ('dir') there behind the app's back. */
  seed(entries: Record<string, string>): void
  /** Everything there: a file's text, or 'dir' for a folder. */
  listing(): Record<string, string>
  /** The bytes of a file there; throws when there is none. */
  bytesOf(name: string): Uint8Array
  /** How many writes went through. */
  readonly writes: number
  setAccess(access: Exclude<FolderAccess, 'missing'>): void
  /** What the browser answers the next requestAccess. */
  answerRequest(access: Exclude<FolderAccess, 'missing'>): void
  /** How many times the person was asked. */
  readonly requests: number
  /** The folder was moved or deleted. */
  vanish(): void
  /** Every write fails with `code` until called with null. */
  failWrites(code: VaultFsErrorCode | null): void
}

const decoder = new TextDecoder()

export function createMemoryBackupFolder(name: string): MemoryBackupFolder {
  const nodes = new Map<string, Node>()
  let access: Exclude<FolderAccess, 'missing'> = 'granted'
  let answer: Exclude<FolderAccess, 'missing'> = 'granted'
  let requests = 0
  let writes = 0
  let gone = false
  let failure: VaultFsErrorCode | null = null

  const usable = (): void => {
    if (gone) throw new VaultFsError('not-found', undefined, { detail: 'the folder is gone' })
    if (access !== 'granted') throw new VaultFsError('unavailable', undefined, { detail: access })
  }
  const run = <T>(operation: () => T): Promise<T> =>
    new Promise((resolve) => {
      resolve(operation())
    })

  return {
    name,
    get requests() {
      return requests
    },
    get writes() {
      return writes
    },
    bytesOf: (file) => {
      const node = nodes.get(file)
      if (node?.kind !== 'file') throw new Error(`no file ${file}`)
      return node.bytes
    },
    access: () => run(() => (gone ? 'missing' : access)),
    requestAccess: () =>
      run(() => {
        if (gone) return 'missing'
        requests++
        if (access !== 'denied') access = answer
        return access
      }),
    fileNames: () =>
      run(() => {
        usable()
        return [...nodes].filter(([, node]) => node.kind === 'file').map(([entry]) => entry)
      }),
    writeFile: (file, bytes) =>
      run(() => {
        assertPlainFileName(file)
        usable()
        // The temporary file is dropped on failure, so the earlier one stays as it was.
        if (failure !== null) throw new VaultFsError(failure, undefined, { detail: file })
        if (nodes.get(file)?.kind === 'dir') {
          throw new VaultFsError('invalid-path', undefined, { detail: file })
        }
        nodes.set(file, { kind: 'file', bytes: bytes.slice() })
        writes++
      }),
    removeFile: (file) =>
      run(() => {
        assertPlainFileName(file)
        usable()
        const node = nodes.get(file)
        if (node === undefined) throw new VaultFsError('not-found', undefined, { detail: file })
        if (node.kind === 'dir') throw new VaultFsError('invalid-path', undefined, { detail: file })
        nodes.delete(file)
      }),
    seed: (entries) => {
      for (const [entry, content] of Object.entries(entries)) {
        nodes.set(
          entry,
          content === 'dir'
            ? { kind: 'dir' }
            : { kind: 'file', bytes: new TextEncoder().encode(content) },
        )
      }
    },
    listing: () =>
      Object.fromEntries(
        [...nodes].map(([entry, node]) => [
          entry,
          node.kind === 'dir' ? 'dir' : decoder.decode(node.bytes),
        ]),
      ),
    setAccess: (next) => {
      access = next
    },
    answerRequest: (next) => {
      answer = next
    },
    vanish: () => {
      gone = true
    },
    failWrites: (code) => {
      failure = code
    },
  }
}

export interface MemoryBackupFolders extends BackupFolders {
  /** What the next pick() returns; without it, the person cancels. */
  nextPick(folder: BackupFolder | null): void
  /** How many times the picker opened. */
  readonly picks: number
}

/** The chosen folders of one device, in memory; its tabs share it to share the copy lock. */
export function createMemoryBackupFolders(): MemoryBackupFolders {
  const chosen = new Map<string, BackupFolder>()
  const running = new Set<string>()
  let next: BackupFolder | null = null
  let picks = 0
  return {
    get picks() {
      return picks
    },
    nextPick: (folder) => {
      next = folder
    },
    pick: () => {
      picks++
      const folder = next
      next = null
      return Promise.resolve(folder)
    },
    load: (vaultId) => Promise.resolve(chosen.get(vaultId) ?? null),
    remember: (vaultId, folder) => {
      chosen.set(vaultId, folder)
      return Promise.resolve()
    },
    forget: (vaultId) => {
      chosen.delete(vaultId)
      return Promise.resolve()
    },
    exclusive: async (vaultId, task) => {
      if (running.has(vaultId)) return false
      running.add(vaultId)
      try {
        await task()
        return true
      } finally {
        running.delete(vaultId)
      }
    },
  }
}
