import {
  isVaultFsError,
  type BackupFolder,
  type BackupFolders,
  type FolderAccess,
  type LocalStore,
} from '@/platform/types'
import { backupFileName, backupsToRemove, isBackupDue, type BackupFrequency } from '@/vault'
import type { Session } from './session'

// The automatic copy of the open vault into a folder of the computer (Chrome, Edge). The folder is
// remembered by the platform, per vault, on this device; the frequency, the date of the last copy
// and the last problem sit beside it in the device store. Nothing here goes into the vault.

/** Why the last copy failed. */
export type FolderCopyProblem = 'quota' | 'write' | 'missing' | 'denied' | 'unexpected'

export type FolderBackupSnapshot =
  /** The browser cannot write to a folder of the computer. */
  | { status: 'unsupported' }
  /** No open vault yet, or this device's choice is still being read. */
  | { status: 'waiting' }
  | { status: 'off' }
  | {
      status: 'on'
      /** The open vault, whose copies these are (their names say so: see backupFileName). */
      vaultId: string
      folderName: string
      frequency: BackupFrequency
      lastCopyAt: Date | null
      access: FolderAccess
      /** A copy is owed by the frequency. */
      due: boolean
      copying: boolean
      /** What went wrong with the last attempt; null once a copy went through. */
      problem: FolderCopyProblem | null
    }

export type FolderCopyResult =
  | { ok: true; fileName: string; folderName: string }
  | {
      ok: false
      reason:
        | FolderCopyProblem
        /** The person closed the picker. */
        | 'cancelled'
        /** Another copy (here or in another tab), an import or an export is running. */
        | 'busy'
        /** No open vault or no folder chosen. */
        | 'off'
    }

export interface FolderBackup {
  getSnapshot: () => FolderBackupSnapshot
  subscribe: (listener: () => void) => () => void
  /** Reads where things stand and, when a copy is due and allowed, makes it. Never asks anything. */
  check: () => Promise<void>
  /** Reads where things stand; never copies, never asks anything. */
  refresh: () => Promise<void>
  /** Opens the system's folder picker (call it in answer to a click), then copies into the folder. */
  choose: () => Promise<FolderCopyResult>
  /** Copies now; asks the browser for access first when it must (call it in answer to a click). */
  copyNow: () => Promise<FolderCopyResult>
  setFrequency: (frequency: BackupFrequency) => Promise<void>
  /** Forgets the folder on this device; the copies already there stay. */
  stop: () => Promise<void>
  /** Checks a moment after a vault opens, then every `every` ms; returns the function that stops. */
  start: () => () => void
}

export interface FolderBackupOptions {
  /** Null where the browser cannot write to a folder. */
  folders: BackupFolders | null
  local: LocalStore
  session: Session
  now?: () => Date
  /** After a vault opens, the first check waits this long, so the first screen comes first. */
  firstCheckDelay?: number
  /** Between checks while the app stays open. */
  every?: number
}

const HOUR = 60 * 60 * 1000
const DEFAULT_FREQUENCY: BackupFrequency = 'weekly'
const PROBLEMS: readonly FolderCopyProblem[] = ['quota', 'write', 'missing', 'denied', 'unexpected']

interface DeviceRecord {
  frequency: BackupFrequency
  lastCopyAt: Date | null
  problem: FolderCopyProblem | null
}

const recordKey = (vaultId: string) => `folder-copy:${vaultId}`

/** What the device store holds, read defensively: anything unexpected falls back to the default. */
function parseRecord(value: unknown): DeviceRecord {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const at = typeof raw['lastCopyAt'] === 'string' ? new Date(raw['lastCopyAt']) : null
  return {
    frequency: raw['frequency'] === 'daily' ? 'daily' : DEFAULT_FREQUENCY,
    lastCopyAt: at === null || Number.isNaN(at.getTime()) ? null : at,
    problem: PROBLEMS.find((problem) => problem === raw['problem']) ?? null,
  }
}

/** The problem a failed write of the folder stands for. */
function writeProblem(error: unknown): FolderCopyProblem {
  if (isVaultFsError(error, 'quota')) return 'quota'
  if (isVaultFsError(error, 'not-found')) return 'missing'
  if (isVaultFsError(error, 'unavailable')) return 'denied'
  return 'write'
}

export function createFolderBackup(options: FolderBackupOptions): FolderBackup {
  const { folders, local, session } = options
  const now = options.now ?? (() => new Date())
  const listeners = new Set<() => void>()
  let snapshot: FolderBackupSnapshot =
    folders === null ? { status: 'unsupported' } : { status: 'waiting' }
  /** The folder of the open vault, kept so a click reaches the browser without waiting. */
  let current: { vaultId: string; folder: BackupFolder } | null = null
  let copying = false

  function publish(next: FolderBackupSnapshot): void {
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  function openVaultId(): string | null {
    const { state } = session.getSnapshot()
    return state.status === 'ready' ? state.vault.info.vaultId : null
  }

  async function readRecord(vaultId: string): Promise<DeviceRecord> {
    return parseRecord(await local.get(recordKey(vaultId)).catch(() => undefined))
  }

  async function writeRecord(vaultId: string, record: DeviceRecord): Promise<void> {
    await local
      .set(recordKey(vaultId), {
        frequency: record.frequency,
        ...(record.lastCopyAt === null ? {} : { lastCopyAt: record.lastCopyAt.toISOString() }),
        ...(record.problem === null ? {} : { problem: record.problem }),
      })
      .catch(() => undefined)
  }

  /** The chosen folder of the open vault, or null when there is none (or no open vault). */
  async function folderOf(vaultId: string): Promise<BackupFolder | null> {
    if (current?.vaultId === vaultId) return current.folder
    const folder = (await folders?.load(vaultId).catch(() => null)) ?? null
    current = folder === null ? null : { vaultId, folder }
    return folder
  }

  /** Reads the record and the folder's access and shows them; resolves what it read. */
  async function show(
    vaultId: string,
    folder: BackupFolder,
    access?: FolderAccess,
  ): Promise<{ record: DeviceRecord; access: FolderAccess }> {
    const [record, seen] = await Promise.all([
      readRecord(vaultId),
      access ?? folder.access().catch((): FolderAccess => 'missing'),
    ])
    if (openVaultId() === vaultId && current?.folder === folder) {
      publish({
        status: 'on',
        vaultId,
        folderName: folder.name,
        frequency: record.frequency,
        lastCopyAt: record.lastCopyAt,
        access: seen,
        due: isBackupDue(record.lastCopyAt, now(), record.frequency),
        copying,
        problem: record.problem,
      })
    }
    return { record, access: seen }
  }

  /**
   * Removes this vault's copies past the ones to keep (never another vault's, nor a copy named the
   * old way); a failure here waits for the next copy.
   */
  async function prune(vaultId: string, folder: BackupFolder, written: string): Promise<void> {
    try {
      for (const name of backupsToRemove(await folder.fileNames(), vaultId, written)) {
        await folder.removeFile(name).catch(() => undefined)
      }
    } catch {
      // The copy is there; old ones are removed next time.
    }
  }

  /** One copy, unless another one runs; `force` copies even when none is due. */
  async function copy(
    vaultId: string,
    folder: BackupFolder,
    force: boolean,
  ): Promise<FolderCopyResult> {
    if (copying) return { ok: false, reason: 'busy' }
    copying = true
    if (snapshot.status === 'on') publish({ ...snapshot, copying: true })
    let result: FolderCopyResult = { ok: false, reason: 'busy' }
    try {
      await folders?.exclusive(vaultId, async () => {
        // Read again under the lock: another tab may have just made the copy.
        const record = await readRecord(vaultId)
        if (!force && !isBackupDue(record.lastCopyAt, now(), record.frequency)) {
          result = { ok: false, reason: 'busy' }
          return
        }
        let fileName = ''
        const failedWrites: unknown[] = []
        // Only the vault the copy was decided for: one opened meanwhile is not-ready, nothing written.
        const outcome = await session.copyArchive(vaultId, async (bytes, at) => {
          fileName = backupFileName(vaultId, at)
          try {
            await folder.writeFile(fileName, bytes)
          } catch (error) {
            failedWrites.push(error)
            throw error
          }
          await prune(vaultId, folder, fileName)
        })
        if (outcome.ok) {
          await writeRecord(vaultId, { ...record, lastCopyAt: outcome.at, problem: null })
          result = { ok: true, fileName, folderName: folder.name }
          return
        }
        if (outcome.failure.kind === 'busy' || outcome.failure.kind === 'not-ready') return
        const problem: FolderCopyProblem =
          failedWrites.length === 0 ? 'unexpected' : writeProblem(failedWrites[0])
        await writeRecord(vaultId, { ...record, problem })
        result = { ok: false, reason: problem }
      })
    } catch {
      result = { ok: false, reason: 'unexpected' }
    } finally {
      copying = false
    }
    await show(vaultId, folder).catch(() => undefined)
    return result
  }

  /** Shows where things stand; resolves the folder and what was read, when there is one. */
  async function look(): Promise<{
    vaultId: string
    folder: BackupFolder
    record: DeviceRecord
    access: FolderAccess
  } | null> {
    if (folders === null) return null
    const vaultId = openVaultId()
    if (vaultId === null) {
      current = null
      publish({ status: 'waiting' })
      return null
    }
    const folder = await folderOf(vaultId)
    if (openVaultId() !== vaultId) return null
    if (folder === null) {
      publish({ status: 'off' })
      return null
    }
    return { vaultId, folder, ...(await show(vaultId, folder)) }
  }

  async function check(): Promise<void> {
    const seen = await look()
    if (seen === null) return
    const { vaultId, folder, record, access } = seen
    if (access === 'granted' && isBackupDue(record.lastCopyAt, now(), record.frequency)) {
      await copy(vaultId, folder, false)
    }
  }

  async function copyNow(): Promise<FolderCopyResult> {
    const vaultId = openVaultId()
    if (folders === null || vaultId === null) return { ok: false, reason: 'off' }
    const folder = await folderOf(vaultId)
    if (folder === null) return { ok: false, reason: 'off' }
    let access = await folder.access().catch((): FolderAccess => 'missing')
    // Only here, in answer to the person's click, may the browser ask them.
    if (access === 'prompt')
      access = await folder.requestAccess().catch((): FolderAccess => 'denied')
    if (access !== 'granted') {
      await show(vaultId, folder, access)
      return { ok: false, reason: access === 'prompt' ? 'denied' : access }
    }
    return copy(vaultId, folder, true)
  }

  async function choose(): Promise<FolderCopyResult> {
    const vaultId = openVaultId()
    if (folders === null || vaultId === null) return { ok: false, reason: 'off' }
    let folder: BackupFolder | null
    try {
      folder = await folders.pick()
    } catch {
      return { ok: false, reason: 'unexpected' }
    }
    if (folder === null) return { ok: false, reason: 'cancelled' }
    try {
      await folders.remember(vaultId, folder)
    } catch {
      return { ok: false, reason: 'unexpected' }
    }
    current = { vaultId, folder }
    const record = await readRecord(vaultId)
    await writeRecord(vaultId, { ...record, problem: null })
    return copyNow()
  }

  async function setFrequency(frequency: BackupFrequency): Promise<void> {
    const vaultId = openVaultId()
    if (vaultId === null) return
    await writeRecord(vaultId, { ...(await readRecord(vaultId)), frequency })
    await check()
  }

  async function stop(): Promise<void> {
    const vaultId = openVaultId()
    if (folders === null || vaultId === null) return
    current = null
    await folders.forget(vaultId).catch(() => undefined)
    await local.delete(recordKey(vaultId)).catch(() => undefined)
    if (openVaultId() === vaultId) publish({ status: 'off' })
  }

  function start(): () => void {
    if (folders === null) return () => undefined
    const firstCheckDelay = options.firstCheckDelay ?? 2000
    let seen: string | null = null
    let first: ReturnType<typeof setTimeout> | undefined
    const onSession = () => {
      const vaultId = openVaultId()
      if (vaultId === seen) return
      seen = vaultId
      clearTimeout(first)
      current = null
      if (vaultId === null) {
        publish({ status: 'waiting' })
        return
      }
      // Where things stand at once; the copy itself waits for the first screen.
      void look().catch(() => undefined)
      first = setTimeout(() => void check().catch(() => undefined), firstCheckDelay)
    }
    const unsubscribe = session.subscribe(onSession)
    onSession()
    const timer = setInterval(() => void check().catch(() => undefined), options.every ?? HOUR)
    return () => {
      unsubscribe()
      clearTimeout(first)
      clearInterval(timer)
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    check,
    refresh: async () => {
      await look()
    },
    choose,
    copyNow,
    setFrequency,
    stop,
    start,
  }
}
