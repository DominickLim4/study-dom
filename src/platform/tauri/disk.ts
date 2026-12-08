// The few file operations the folder vault needs from the computer, on absolute paths of the
// system. The desktop app answers them through Tauri's file system plugin; the tests through
// Node's, on a real folder of the same disk, so the vault logic above runs unchanged in both.

export type DiskKind = 'file' | 'dir' | 'link' | 'other'

/** `mtime` in whole milliseconds since the epoch. Links are reported as links, never followed. */
export interface DiskStat {
  kind: DiskKind
  size: number
  mtime: number
}

export interface DiskEntry {
  /** As stored on disk: any Unicode form, any case. */
  name: string
  kind: DiskKind
}

/** 'unsupported': the disk cannot do what was asked at all (a pen drive formatted FAT32 or exFAT). */
export type DiskErrorCode =
  'not-found' | 'exists' | 'denied' | 'busy' | 'no-space' | 'unsupported' | 'other'

export class DiskError extends Error {
  readonly code: DiskErrorCode

  constructor(code: DiskErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? {} : { cause: options.cause })
    this.name = 'DiskError'
    this.code = code
  }
}

export function isDiskError(error: unknown, code?: DiskErrorCode): error is DiskError {
  return error instanceof DiskError && (code === undefined || error.code === code)
}

/**
 * What a watcher saw. 'modify' on a folder is its own metadata, never a change inside it.
 * 'rescan' (no paths): the system lost track of what changed, as when its buffer overflows; any
 * file below the watched folder may have changed.
 */
export interface DiskEvent {
  kind: 'create' | 'modify' | 'remove' | 'rename' | 'rescan' | 'other'
  paths: string[]
}

export interface Disk {
  readonly separator: '\\' | '/'
  /** null when nothing is there. */
  lstat(path: string): Promise<DiskStat | null>
  readDir(path: string): Promise<DiskEntry[]>
  readFile(path: string): Promise<Uint8Array>
  /** Creates the file or replaces its whole content. */
  writeFile(path: string, bytes: Uint8Array): Promise<void>
  /** One level; 'exists' when something is there already. */
  mkdir(path: string): Promise<void>
  /** Replaces a file at `to`, as the system's own move does. */
  rename(from: string, to: string): Promise<void>
  /** Moves a file or folder to `to`, never replacing anything: 'exists' when something is there. */
  move(from: string, to: string): Promise<void>
  remove(path: string, options: { recursive: boolean }): Promise<void>
  /** Watches `path` and everything below it; resolves to the function that stops watching. */
  watch(path: string, onEvents: (events: DiskEvent[]) => void): Promise<() => void>
}
