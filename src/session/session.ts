import {
  isVaultFsError,
  type PickedVaultFolder,
  type Platform,
  type RecoveryStore,
  type VaultFS,
  type VaultFsErrorCode,
  type VaultFolders,
  type VaultPath,
} from '@/platform/types'
import {
  ArchiveError,
  createVault,
  exportFileName,
  exportVault,
  importVault,
  inspectArchive,
  openVault,
  replaceVault,
  type ArchiveProblem,
  type ArchiveReport,
  type OpenResult,
  type Vault,
  type VaultIndex,
  type VaultIndexHandle,
} from '@/vault'
import { createIndexOwner } from './index-owner'
import { createPendingWrites, type PendingFlush } from './pending'

/** Why the vault could not be opened; each one gets its own screen. */
export type SessionProblem =
  /** The browser gives this page no file storage (a private window in Safari, for example). */
  | { kind: 'unavailable' }
  /** The record of which vault is active cannot be read, or names a folder that is gone. */
  | { kind: 'pointer' }
  | { kind: 'corrupt'; reason: string }
  | { kind: 'newer-schema'; found: number }
  /** Desktop: the folder in use cannot be found (moved, renamed, or the Drive is not running). */
  | { kind: 'folder-missing' }
  | { kind: 'unexpected'; detail: string }

export type SessionState =
  | { status: 'loading' }
  /** Storage works and holds no vault yet; on a computer, also before a folder is chosen. */
  | { status: 'first-run' }
  | { status: 'ready'; vault: Vault }
  | { status: 'error'; problem: SessionProblem }

/** Whether the browser promised not to evict the vault under storage pressure. */
export type Persistence = 'unknown' | 'asking' | 'granted' | 'not-granted'

/** 'copying': the archive going to the folder chosen for automatic copies. */
export type SessionTask = 'creating' | 'importing' | 'exporting' | 'copying'

export interface SessionSnapshot {
  state: SessionState
  persistence: Persistence
  /** The last export of the open vault from this device; null when there was none. */
  lastExportAt: Date | null
  /** A task that blocks the others while it runs. */
  task: SessionTask | null
}

export type ActionFailure =
  | { kind: 'busy' }
  | { kind: 'not-ready' }
  | { kind: 'archive'; problem: ArchiveProblem }
  | { kind: 'storage'; code: VaultFsErrorCode }
  /**
   * A vault folder refused: it holds other files ('not-empty'), some text could not be saved
   * before leaving the folder in use ('unsaved'), or there are no folders here ('unsupported').
   */
  | { kind: 'folder'; problem: 'not-empty' | 'unsaved' | 'unsupported' }
  | { kind: 'unexpected'; detail: string }

export type ActionResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; failure: ActionFailure }

export interface SessionOptions {
  /** Hands the exported archive to the person (a download on the web). */
  save: (bytes: Uint8Array, fileName: string) => void
  now?: () => Date
  /**
   * Makes the index of an opened vault (a worker on the web, in-process in tests). Without it the
   * session has no index.
   */
  createIndex?: (vault: Vault) => VaultIndexHandle
  /** Waits before recreating an index whose worker or storage failed; see DEFAULT_INDEX_RETRY_DELAYS. */
  indexRetryDelays?: readonly number[]
}

export interface Session {
  getSnapshot: () => SessionSnapshot
  subscribe: (listener: () => void) => () => void
  /** Opens the vault from scratch, showing the loading state; also the "try again" of error screens. */
  open: () => Promise<void>
  /** First run only: creates the vault, then asks the browser to keep it. */
  create: () => Promise<ActionResult>
  /** Reads an archive without writing anything, to show what an import would bring. */
  inspect: (zip: Uint8Array) => Promise<ActionResult<{ report: ArchiveReport }>>
  /** Replaces the whole vault with the archive; the current one is untouched if anything fails. */
  importArchive: (zip: Uint8Array) => Promise<ActionResult>
  /** Desktop: the vault folder of this computer; null where the platform keeps the vault. */
  vaultFolders: () => VaultFolders | null
  /**
   * Desktop: makes a picked folder this computer's vault folder and opens it. An empty folder
   * becomes a new vault; a folder with a vault opens as it is; any other folder is refused.
   * Unsaved text is saved first. The folder used before is left as it is.
   */
  useFolder: (folder: PickedVaultFolder) => Promise<ActionResult>
  /** Desktop: writes an exported vault into a picked empty folder, then uses that folder. */
  importArchiveToFolder: (folder: PickedVaultFolder, zip: Uint8Array) => Promise<ActionResult>
  /** The open vault as a zip, handed to `save`; also works on a vault that opened with a problem. */
  exportArchive: () => Promise<ActionResult<{ fileName: string; at: Date }>>
  /**
   * The open vault's archive, made as exportArchive makes it, handed to `write` (the folder copy)
   * instead of `save`. Counts as the last export once `write` resolves. Only for an open vault, and
   * only when it is the vault `vaultId` names (the copy was decided for it): otherwise not-ready,
   * and `write` is never called.
   */
  copyArchive: (
    vaultId: string,
    write: (bytes: Uint8Array, at: Date) => Promise<void>,
  ) => Promise<ActionResult<{ at: Date }>>
  /** Whether there is a vault to export (open, or found with a problem). */
  canExport: () => boolean
  /** Asks the browser for persistent storage without waiting: Firefox may never answer. */
  requestPersistence: () => void
  /** The open vault's file system, for features that read it; null unless ready. */
  vaultFs: () => VaultFS | null
  /**
   * The index of the open vault; null unless ready. It is replaced when the vault is, and when it
   * fails for good reason (its worker or its storage went away): follow subscribeIndex.
   */
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
  /** This page's recovery store for the open vault; null unless ready. */
  recovery: () => RecoveryStore | null
  /**
   * Registers a buffer holding unsaved text of `path`; `flush` saves it. Until the returned
   * function is called, flushPending(path) runs it.
   */
  registerPendingWrite: (path: VaultPath, flush: PendingFlush) => () => void
  /**
   * Saves what buffers hold for `path` (or for every path) and waits. Call it before writing a
   * file from elsewhere. Resolves false when some of that text could not be saved.
   */
  flushPending: (path?: VaultPath) => Promise<boolean>
  dispose: () => void
}

const lastExportKey = (vaultId: string) => `last-export:${vaultId}`

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}

function toFailure(error: unknown): ActionFailure {
  if (error instanceof ArchiveError) return { kind: 'archive', problem: error.problem }
  if (isVaultFsError(error)) return { kind: 'storage', code: error.code }
  return { kind: 'unexpected', detail: describe(error) }
}

function restoreProblem(error: unknown, folders: boolean): SessionProblem {
  if (folders && isVaultFsError(error, 'not-found')) return { kind: 'folder-missing' }
  if (isVaultFsError(error, 'unavailable'))
    return { kind: folders ? 'folder-missing' : 'unavailable' }
  if (isVaultFsError(error, 'io')) return { kind: 'pointer' }
  return { kind: 'unexpected', detail: describe(error) }
}

function stateOf(result: OpenResult): SessionState {
  switch (result.status) {
    case 'ok':
      return { status: 'ready', vault: result.vault }
    case 'empty':
      return { status: 'first-run' }
    case 'corrupt':
      return { status: 'error', problem: { kind: 'corrupt', reason: result.reason } }
    case 'newer-schema':
      return { status: 'error', problem: { kind: 'newer-schema', found: result.found } }
  }
}

export function createSession(platform: Platform, options: SessionOptions): Session {
  const now = options.now ?? (() => new Date())
  const listeners = new Set<() => void>()
  let snapshot: SessionSnapshot = {
    state: { status: 'loading' },
    persistence: 'unknown',
    lastExportAt: null,
    task: null,
  }
  /** The file system behind 'first-run' or 'ready'. */
  let fs: VaultFS | null = null
  let stopWatching: (() => void) | null = null
  /** Each load gets a number; a load that finishes after a newer one started is dropped. */
  let generation = 0
  let disposed = false
  const pending = createPendingWrites()
  const folders = platform.vaultFolders
  const indexes =
    options.createIndex === undefined
      ? null
      : createIndexOwner({
          create: options.createIndex,
          ...(options.indexRetryDelays === undefined
            ? {}
            : { retryDelays: options.indexRetryDelays }),
        })

  function update(patch: Partial<SessionSnapshot>): void {
    if (disposed) return
    snapshot = { ...snapshot, ...patch }
    for (const listener of [...listeners]) listener()
  }

  function watch(target: VaultFS, status: 'first-run' | 'ready'): void {
    stopWatching = target.watch((paths) => {
      // Creating and importing reload the vault themselves when they finish.
      if (snapshot.task === 'creating' || snapshot.task === 'importing') return
      // [''] means the whole vault was replaced (an import in another tab): this handle is dead.
      // Before a vault exists, any change means another tab created or imported one.
      if (status === 'first-run' ? paths.length > 0 : paths.includes('')) void load()
    })
  }

  async function loadVaultDetails(vault: Vault, mine: number): Promise<void> {
    const [stored, persisted] = await Promise.all([
      platform.local.get<string>(lastExportKey(vault.info.vaultId)).catch(() => undefined),
      platform.storage.persisted().catch(() => false),
    ])
    if (mine !== generation) return
    const at = typeof stored === 'string' ? new Date(stored) : null
    update({
      lastExportAt: at === null || Number.isNaN(at.getTime()) ? null : at,
      ...(snapshot.persistence === 'asking'
        ? {}
        : { persistence: persisted ? 'granted' : 'not-granted' }),
    })
  }

  /** restoreVault + openVault. Never writes to the vault, whatever it finds. */
  async function load(): Promise<void> {
    const mine = ++generation
    let next: SessionState | undefined
    let nextFs: VaultFS | null = null
    try {
      nextFs = await platform.restoreVault()
    } catch (error) {
      next = { status: 'error', problem: restoreProblem(error, folders !== null) }
    }
    if (nextFs !== null) {
      try {
        next = stateOf(await openVault(nextFs))
      } catch (error) {
        next = { status: 'error', problem: restoreProblem(error, folders !== null) }
      }
    }
    // On a computer, no vault yet means no folder chosen yet: the first run asks for one.
    next ??=
      folders === null
        ? { status: 'error', problem: { kind: 'unavailable' } }
        : { status: 'first-run' }
    if (mine !== generation || disposed) return

    stopWatching?.()
    stopWatching = null
    // Kept for a vault that opened with a problem too, so it can still be exported as it is.
    fs = nextFs
    const sameVault =
      next.status === 'ready' &&
      snapshot.state.status === 'ready' &&
      snapshot.state.vault.info.vaultId === next.vault.info.vaultId
    // Every load opens the vault again (a fresh handle), so its index starts over too.
    if (next.status === 'ready') indexes?.open(next.vault)
    else indexes?.close()
    update({ state: next, ...(sameVault ? {} : { lastExportAt: null }) })
    if (next.status === 'ready') {
      watch(next.vault.fs, 'ready')
      await loadVaultDetails(next.vault, mine)
    } else if (next.status === 'first-run' && nextFs !== null) {
      watch(nextFs, 'first-run')
    }
  }

  function requestPersistence(): void {
    if (snapshot.persistence === 'granted' || snapshot.persistence === 'asking') return
    update({ persistence: 'asking' })
    platform.storage.requestPersist().then(
      (granted) => {
        update({ persistence: granted ? 'granted' : 'not-granted' })
      },
      () => {
        update({ persistence: 'not-granted' })
      },
    )
  }

  /** Remembers the date of a copy that reached the person (a download or the chosen folder). */
  async function rememberExport(vaultId: string, at: Date): Promise<void> {
    update({ lastExportAt: at })
    // The copy already exists; failing to remember its date is not a failed copy.
    await platform.local.set(lastExportKey(vaultId), at.toISOString()).catch(() => undefined)
  }

  async function runTask<T extends object>(
    task: SessionTask,
    work: () => Promise<ActionResult<T>>,
  ): Promise<ActionResult<T>> {
    if (snapshot.task !== null) return { ok: false, failure: { kind: 'busy' } }
    update({ task })
    try {
      return await work()
    } catch (error) {
      return { ok: false, failure: toFailure(error) }
    } finally {
      update({ task: null })
    }
  }

  /**
   * Stages a picked folder, lets `fill` write into it, then makes it the folder in use. Text the
   * editor holds is saved first; a folder that cannot take a vault is refused before anything.
   */
  function switchFolder(
    task: 'creating' | 'importing',
    folder: PickedVaultFolder,
    accepts: (contents: PickedVaultFolder['contents']) => boolean,
    fill: (staged: VaultFS) => Promise<unknown>,
  ): Promise<ActionResult> {
    if (folders === null) {
      return Promise.resolve({ ok: false, failure: { kind: 'folder', problem: 'unsupported' } })
    }
    if (!accepts(folder.contents)) {
      return Promise.resolve({ ok: false, failure: { kind: 'folder', problem: 'not-empty' } })
    }
    return runTask(task, async (): Promise<ActionResult> => {
      if (!(await pending.flush())) {
        return { ok: false, failure: { kind: 'folder', problem: 'unsaved' } }
      }
      const staged = await folders.stage(folder)
      try {
        await fill(staged.fs)
        await staged.commit()
      } catch (error) {
        await staged.discard().catch(() => undefined)
        throw error
      }
      await load()
      return { ok: true }
    })
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async open() {
      indexes?.close()
      update({ state: { status: 'loading' } })
      await load()
    },

    create() {
      return runTask('creating', async (): Promise<ActionResult> => {
        const target = fs
        if (snapshot.state.status !== 'first-run' || target === null) {
          return { ok: false, failure: { kind: 'not-ready' } }
        }
        try {
          await createVault(target, now())
        } catch (error) {
          // Another tab created it a moment ago: open that one.
          if (!isVaultFsError(error, 'exists')) throw error
        }
        await load()
        requestPersistence()
        return { ok: true }
      })
    },

    vaultFolders: () => folders,

    useFolder: (folder) =>
      switchFolder(
        'creating',
        folder,
        (contents) => contents !== 'other',
        async (staged) => {
          if (folder.contents === 'empty') await createVault(staged, now())
        },
      ),

    importArchiveToFolder: (folder, zip) =>
      switchFolder(
        'importing',
        folder,
        (contents) => contents === 'empty',
        (staged) => importVault(staged, zip),
      ),

    async inspect(zip) {
      try {
        return { ok: true, report: await inspectArchive(zip) }
      } catch (error) {
        return { ok: false, failure: toFailure(error) }
      }
    },

    importArchive(zip) {
      return runTask('importing', async (): Promise<ActionResult> => {
        await replaceVault(platform, zip)
        await load()
        requestPersistence()
        return { ok: true }
      })
    },

    exportArchive() {
      return runTask(
        'exporting',
        async (): Promise<ActionResult<{ fileName: string; at: Date }>> => {
          const state = snapshot.state
          const source = fs
          // A damaged vault can be exported as it is, to repair it or keep it before replacing it.
          if (source === null || (state.status !== 'ready' && state.status !== 'error')) {
            return { ok: false, failure: { kind: 'not-ready' } }
          }
          const bytes = await exportVault(source)
          const at = now()
          const fileName = exportFileName(at)
          options.save(bytes, fileName)
          if (state.status === 'ready') await rememberExport(state.vault.info.vaultId, at)
          return { ok: true, fileName, at }
        },
      )
    },

    copyArchive(vaultId, write) {
      return runTask('copying', async (): Promise<ActionResult<{ at: Date }>> => {
        const state = snapshot.state
        const source = fs
        if (source === null || state.status !== 'ready' || state.vault.info.vaultId !== vaultId) {
          return { ok: false, failure: { kind: 'not-ready' } }
        }
        const bytes = await exportVault(source)
        const at = now()
        await write(bytes, at)
        // Still the same vault: an import meanwhile waits for this task.
        await rememberExport(state.vault.info.vaultId, at)
        return { ok: true, at }
      })
    },

    requestPersistence,

    canExport: () =>
      fs !== null && (snapshot.state.status === 'ready' || snapshot.state.status === 'error'),

    vaultFs: () => (snapshot.state.status === 'ready' ? fs : null),

    // The owner opens an index only for a ready vault and closes it when the vault goes.
    index: () => indexes?.current() ?? null,

    subscribeIndex: (listener) => indexes?.subscribe(listener) ?? (() => undefined),

    recovery: () =>
      snapshot.state.status === 'ready'
        ? platform.recovery(snapshot.state.vault.info.vaultId)
        : null,

    registerPendingWrite: (path, flush) => pending.register(path, flush),

    flushPending: (path) => pending.flush(path),

    dispose() {
      disposed = true
      generation++
      stopWatching?.()
      stopWatching = null
      indexes?.close()
      listeners.clear()
    },
  }
}
