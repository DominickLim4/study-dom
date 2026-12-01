/** Relative to the vault root, '/' separated, NFC, no leading '/'. '' is the root. */
export type VaultPath = string

/** `mtime` is in milliseconds since the epoch. */
export interface Stat {
  size: number
  mtime: number
}

export interface Entry extends Stat {
  path: VaultPath
  kind: 'file' | 'dir'
}

export type VaultFsErrorCode =
  'not-found' | 'exists' | 'changed' | 'invalid-path' | 'unavailable' | 'quota' | 'io'

export class VaultFsError extends Error {
  code: VaultFsErrorCode
  path?: VaultPath

  constructor(
    code: VaultFsErrorCode,
    path?: VaultPath,
    options?: { detail?: string; cause?: unknown },
  ) {
    const where = path === undefined ? '' : ` (${path === '' ? '<root>' : path})`
    const detail = options?.detail === undefined ? '' : `: ${options.detail}`
    super(`${code}${where}${detail}`, options?.cause === undefined ? {} : { cause: options.cause })
    this.name = 'VaultFsError'
    this.code = code
    if (path !== undefined) this.path = path
  }
}

export function isVaultFsError(error: unknown, code?: VaultFsErrorCode): error is VaultFsError {
  return error instanceof VaultFsError && (code === undefined || error.code === code)
}

export interface WriteOptions {
  /**
   * Stat: write only if the file on disk still has this stat. null: write only if it does not exist. Absent: unconditional.
   * Pass the stat that came with the content (readText, readBytes) or that write returned: a stat
   * from list or stat can describe a write still in progress elsewhere, so it only tells whether to read.
   */
  ifUnchanged?: Stat | null
}

export interface VaultFS {
  list(dir: VaultPath, opts?: { recursive?: boolean }): Promise<Entry[]>
  stat(path: VaultPath): Promise<Stat | null>
  readText(path: VaultPath): Promise<{ text: string; stat: Stat }>
  readBytes(path: VaultPath): Promise<{ bytes: Uint8Array; stat: Stat }>
  /** Creates missing parent directories. */
  write(path: VaultPath, data: string | Uint8Array, opts?: WriteOptions): Promise<Stat>
  /** Throws 'exists' if the destination exists. */
  rename(from: VaultPath, to: VaultPath): Promise<void>
  /** File or directory, recursive. */
  remove(path: VaultPath): Promise<void>
  /**
   * Reports changed paths: changes made through this handle, through other handles to the same
   * vault and, on the web, in other tabs. A directory path stands for its whole subtree, so ['']
   * means the whole vault changed (for example, it was replaced by an import).
   */
  watch(onChange: (paths: VaultPath[]) => void): () => void
}

export interface LocalStore {
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
}

export interface StagedVault {
  fs: VaultFS
  commit(): Promise<void>
  discard(): Promise<void>
}

/**
 * A small device-local store of text not saved to the vault yet: what was typed a moment before
 * the page closed. Synchronous, so it can be written while the page goes away. Never inside the
 * vault. Each page (browser tab) owns its entries; when a page is gone (closed, reloaded,
 * crashed) its entries stay on the device until another page adopts them.
 */
export interface RecoveryStore {
  /** The keys of this page's entries. */
  keys(): string[]
  get(key: string): string | null
  /**
   * Throws VaultFsError('quota') when the device refuses the space and
   * VaultFsError('unavailable') when there is no such storage; nothing else is lost when it does.
   */
  set(key: string, value: string): void
  remove(key: string): void
  /**
   * Moves the entries of pages that are gone under this page and returns their keys here. Entries
   * of pages still open are left alone. An entry whose key this page already uses gets a new key.
   */
  adoptOrphans(): Promise<string[]>
}

export interface Platform {
  kind: 'web' | 'memory'
  /** Device state; never stored inside the vault. */
  local: LocalStore
  /** Web: always the vault kept in this browser. */
  restoreVault(): Promise<VaultFS | null>
  /** An empty area to build a new vault in; commit() switches the active vault at once and deletes the old one. */
  stageVault(): Promise<StagedVault>
  /** This page's recovery store for the vault `vaultId`; device state, never in the vault. */
  recovery(vaultId: string): RecoveryStore
  storage: {
    persisted(): Promise<boolean>
    requestPersist(): Promise<boolean>
    estimate(): Promise<{ usage: number; quota: number } | null>
  }
}
