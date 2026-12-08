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

/**
 * What the app may do with a chosen folder right now. 'prompt': the browser must ask the person
 * first (only in answer to a click). 'missing': the folder was moved or deleted.
 */
export type FolderAccess = 'granted' | 'prompt' | 'denied' | 'missing'

/**
 * A real folder on the person's computer, chosen by them, where the app keeps copies of the
 * vault. Only files right inside it are reached, by name; never a folder, never deeper. Errors are
 * VaultFsError: 'quota' (the disk is full), 'not-found' (the folder or file is gone),
 * 'unavailable' (no permission), 'invalid-path' (not a plain file name), 'io' (anything else).
 */
export interface BackupFolder {
  /** The folder's own name, as the person sees it; never a full path. */
  readonly name: string
  /** Never asks the person. */
  access(): Promise<FolderAccess>
  /** May ask the person: call it only in answer to their click. */
  requestAccess(): Promise<FolderAccess>
  /** The names of the files right inside the folder (folders left out). */
  fileNames(): Promise<string[]>
  /**
   * Writes all of `bytes` under a temporary name, then gives the file `name`, replacing a file of
   * that name. A failure never leaves a partial file under `name` and leaves a file that was there
   * as it was; a folder named `name` is refused and never removed.
   */
  writeFile(name: string, bytes: Uint8Array): Promise<void>
  /** Removes the file `name`; refuses a folder. */
  removeFile(name: string): Promise<void>
}

/** The folders chosen for copies on this device, one per vault; device state, never in the vault. */
export interface BackupFolders {
  /** Opens the system's folder picker (only in answer to a click); null when the person cancels. */
  pick(): Promise<BackupFolder | null>
  load(vaultId: string): Promise<BackupFolder | null>
  remember(vaultId: string, folder: BackupFolder): Promise<void>
  forget(vaultId: string): Promise<void>
  /**
   * Runs `task` unless a copy of this vault is already running in this page or another tab of
   * this device; resolves whether it ran.
   */
  exclusive(vaultId: string, task: () => Promise<void>): Promise<boolean>
}

/**
 * What a folder picked for the vault holds: 'empty' (the files the systems keep in folders by
 * themselves do not count) or 'vault'. Refused: 'other' (files that are not a vault), 'drive' (a
 * whole drive, such as a pen drive's), 'system' (the person's home folder itself, or a folder of
 * the system), 'unusable' (a link or junction to another folder, or a folder the app cannot read).
 */
export type VaultFolderContents = 'empty' | 'vault' | 'other' | 'drive' | 'system' | 'unusable'

/** Whether a vault can live in a folder holding `contents`. */
export function isUsableFolder(contents: VaultFolderContents): boolean {
  return contents === 'empty' || contents === 'vault'
}

/** A folder of the computer, as the person sees it. */
export interface VaultFolder {
  /** The full path, for the person to recognize; never parsed by the app. */
  readonly path: string
  readonly name: string
}

export interface PickedVaultFolder extends VaultFolder {
  readonly contents: VaultFolderContents
}

/**
 * On a computer (desktop) the vault is an ordinary folder the person chooses, which can sit
 * inside a synced folder such as Google Drive's. Device state; the choice never enters the vault.
 */
export interface VaultFolders {
  /** The computer's system, named when it refuses a folder. */
  readonly system: DesktopSystem
  /** The folder in use on this computer; null before one is chosen. */
  current(): Promise<VaultFolder | null>
  /** The system's folder dialog (only in answer to a click); null when the person cancels. */
  pick(): Promise<PickedVaultFolder | null>
  /**
   * A picked folder ('empty' or 'vault') as a staged vault: write into it, then commit() makes it
   * this computer's vault folder. The folder used before is retired and left exactly as it is;
   * nothing in any folder is ever deleted by commit() or discard().
   */
  stage(folder: PickedVaultFolder): Promise<StagedVault>
}

/** A newer version of the installed app, found by `AppUpdates.check()`. */
export interface AppUpdate {
  version: string
  /**
   * Downloads it, checks its signature against the app's own key and installs it. Rejects when
   * the download, the signature or the installer fails: then nothing changed and the version still
   * waits. Windows: the installer closes the app and opens it again in the new version, so on
   * success this never resolves. macOS: resolves once the new version is in place, which opens at
   * the next start of the app, or now through `restart()`.
   */
  install(): Promise<void>
  /** Opens the app again, in the version `install()` put in place (macOS; Windows: nothing). */
  restart(): Promise<void>
}

/** Updates of the app installed on the computer (desktop), from its published releases. */
export interface AppUpdates {
  /** The newer version published, or null when this one is the latest; rejects when it cannot tell. */
  check(): Promise<AppUpdate | null>
}

/** The system of the computer the app is installed on. */
export type DesktopSystem = 'windows' | 'macos'

/** The app's commands the system's menu bar offers (macOS). */
export type ShellMenuCommand = 'settings' | 'new-note' | 'palette' | 'check-update' | 'shortcuts'

/**
 * Where the installed app runs from. 'installed': a place an update can replace it in.
 * 'disk-image': straight from the disk image it came in, which is read-only. 'translocated': macOS
 * runs a copy downloaded from the internet from a hidden read-only place, until the person moves
 * it to Aplicativos.
 */
export type AppLocation = 'installed' | 'disk-image' | 'translocated'

/** The window and the system around the page of the app installed on a computer. */
export interface DesktopShell {
  readonly system: DesktopSystem
  /**
   * The page draws the window's title bar: the system's window buttons sit over the left end of
   * its top bar, and `buttonsWidth` px there are theirs (macOS). null: the system draws a title
   * bar of its own above the page (Windows).
   */
  readonly titleBar: { readonly buttonsWidth: number } | null
  /** Calls back when the window enters or leaves full screen, where the buttons leave the bar. */
  onFullScreen(listener: (fullScreen: boolean) => void): () => void
  /**
   * Makes `element` the title bar: dragging it moves the window, and a double click does what the
   * system's settings say (zoom, by default). Controls inside it keep their own clicks.
   */
  dragRegion(element: HTMLElement): () => void
  /** The commands the person chooses in the system's menu bar. */
  onMenuCommand(listener: (command: ShellMenuCommand) => void): () => void
  /**
   * Asked before the app quits (the person quits, closes its window, or the computer shuts down
   * or logs out): resolves whether it may quit now. One handler at a time; with none, or if it
   * never answers, the app quits.
   */
  onQuit(handler: () => Promise<boolean>): () => void
  /**
   * Whether YouTube's embedded player plays in this window. On a Mac it does not: the window's
   * page is not served over http(s), and the player refuses such a page (its error 153).
   */
  readonly youtubePlays: boolean
  /** Where the app runs from. */
  location(): Promise<AppLocation>
  /** The color the window shows before the page paints (the theme's frame), kept for next time. */
  setBackground(color: string): void
  /**
   * Opens a web address (http or https) in the person's browser. The app's window itself never
   * leaves the app: on a Mac it cannot tell its own navigation from a frame's and loads neither.
   */
  openInBrowser(url: string): void
}

export interface Platform {
  kind: 'web' | 'memory' | 'desktop'
  /** Device state; never stored inside the vault. */
  local: LocalStore
  /** Copies into a folder of the computer; null where the browser cannot write to one. */
  backupFolders: BackupFolders | null
  /** The vault as a folder the person chooses (desktop); null where the platform keeps it. */
  vaultFolders: VaultFolders | null
  /** New versions of the installed app (desktop); null where the app updates otherwise (web). */
  updates: AppUpdates | null
  /** The window and system of the installed app (desktop); null in a browser. */
  desktop: DesktopShell | null
  /**
   * Web: always the vault kept in this browser. Desktop: the vault in the folder in use; null
   * before one is chosen; VaultFsError('not-found') when that folder cannot be found.
   */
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
