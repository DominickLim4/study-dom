// What the build tells the service worker about itself, and the messages between the worker and
// the app's pages. Pure types and constants: this file is part of the worker and of the page.

/**
 * Which part of the app a file belongs to. `shell` is what the first screen needs and is cached
 * when the worker installs; the others are cached the first time they are fetched, or all at once
 * from Configurações › Dados.
 */
export const FILE_GROUPS = [
  'shell',
  'notes',
  'fonts',
  'code',
  'python',
  'drawings',
  'other',
] as const
export type FileGroup = (typeof FILE_GROUPS)[number]

export interface BuildFile {
  /** Relative to the worker's scope, as the build wrote it: `assets/index-x1y2.js`. */
  path: string
  /** Lowercase hex SHA-256 of the bytes. */
  sha256: string
  size: number
  group: FileGroup
}

export interface BuildManifest {
  /** package.json's version. */
  version: string
  /**
   * Identifies this build: a hash of every file's path and content. Two builds with the same files
   * have the same id; any change gives a new one (and a new worker script).
   */
  build: string
  /** The page's entry script. A page whose entry is not this one runs another build. */
  entry: string
  files: BuildFile[]
}

/** The worker's own script, next to index.html. Never cached by the worker. */
export const WORKER_SCRIPT = 'sw.js'

/** A response header the worker adds to what it stores: the hash it checked the bytes against. */
export const HASH_HEADER = 'x-study-dom-sha256'

// ---- page → worker (postMessage, the answer comes back on the port sent along) -------------------

export type PageRequest =
  | { type: 'hello' }
  | { type: 'status' }
  /** Stores these files (already fetched by the page before the worker controlled it). */
  | { type: 'warm'; paths: string[] }
  /** Deletes the caches of other builds: no open page needs them any more. */
  | { type: 'cleanup' }
  /** Deletes everything cached except this build's shell. */
  | { type: 'clear' }
  /** Lets the waiting worker take over (the person accepted the update). */
  | { type: 'activate' }
  /**
   * Takes the asking page under the active worker: a page of this build that loaded while the
   * first worker installed, and arrived after it took over the pages open then.
   */
  | { type: 'claim' }

export interface HelloReply {
  type: 'hello'
  version: string
  build: string
  entry: string
}

export interface GroupStatus {
  group: FileGroup
  files: number
  bytes: number
  cachedFiles: number
  cachedBytes: number
}

export interface StatusReply {
  type: 'status'
  version: string
  build: string
  groups: GroupStatus[]
  /** Files of this build not cached yet, with their size: what "download everything" fetches. */
  missing: { path: string; size: number }[]
  /** Caches of other builds still kept. */
  otherBuilds: number
}

export interface DoneReply {
  type: 'done'
}

// ---- worker → page --------------------------------------------------------------------------

/** A file of the app the worker could not give the page: not cached, and the network failed. */
export interface MissingNotice {
  type: 'missing'
  path: string
  group: FileGroup
}
