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
  /** Stat: write only if the file on disk still has this stat. null: write only if it does not exist. Absent: unconditional. */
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

export interface Platform {
  kind: 'web' | 'memory'
  /** Device state; never stored inside the vault. */
  local: LocalStore
  /** Web: always the vault kept in this browser. */
  restoreVault(): Promise<VaultFS | null>
  /** An empty area to build a new vault in; commit() switches the active vault at once and deletes the old one. */
  stageVault(): Promise<StagedVault>
  storage: {
    persisted(): Promise<boolean>
    requestPersist(): Promise<boolean>
    estimate(): Promise<{ usage: number; quota: number } | null>
  }
}
