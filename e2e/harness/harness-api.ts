// The surface the end-to-end harness page exposes to Playwright: the page implements it with the
// real storage modules, the specs call it through page.evaluate.

export const harnessPort = 4174
/** Served under a subpath, like the app on GitHub Pages, so its worker URLs are checked too. */
export const harnessBase = '/harness/'
export const harnessURL = `http://localhost:${String(harnessPort)}${harnessBase}`

export interface HarnessStat {
  size: number
  mtime: number
}

export interface HarnessFailure {
  ok: false
  /** VaultFsError code, when the failure is one. */
  code?: string
  /** ArchiveError problem, when the failure is one. */
  problem?: string
  message: string
}

export type HarnessResult<T extends object = object> = ({ ok: true } & T) | HarnessFailure

export type SampleArchive = 'not-a-zip' | 'zip-slip' | 'no-vault' | 'newer-schema' | 'large'

export type HarnessIndexQuery = 'tree' | 'notes' | 'search' | 'backlinks'

export interface HarnessIndexStatus {
  phase: string
  indexed: number
  total: number
  errorCode?: string
}

export interface HarnessApi {
  /** restoreVault + openVault. */
  open: () => Promise<HarnessResult<{ status: string; vaultId?: string }>>
  /** restoreVault + createVault. */
  create: () => Promise<HarnessResult<{ vaultId: string }>>
  read: (path: string) => Promise<HarnessResult<{ text: string; stat: HarnessStat }>>
  write: (
    path: string,
    text: string,
    ifUnchanged?: HarnessStat | null,
  ) => Promise<HarnessResult<{ stat: HarnessStat }>>
  /** Every file of the vault as base64. */
  files: () => Promise<HarnessResult<{ files: Record<string, string> }>>
  startWatching: () => Promise<HarnessResult>
  changes: () => Promise<string[][]>
  exportZip: () => Promise<HarnessResult<{ base64: string }>>
  /** replaceVault: stage, import, commit; discard on any failure. */
  replaceWith: (base64: string) => Promise<HarnessResult<{ vaultId: string }>>
  /** The first half of replaceVault, so a test can act between import and commit. */
  stageImport: (base64: string) => Promise<HarnessResult>
  commitStaged: () => Promise<HarnessResult>
  sampleArchive: (kind: SampleArchive) => Promise<string>
  /** Starts the vault index worker for the open vault. */
  indexStart: () => Promise<HarnessResult>
  indexStatus: () => Promise<HarnessIndexStatus | null>
  indexQuery: (
    method: HarnessIndexQuery,
    arg?: string,
  ) => Promise<HarnessResult<{ value: unknown }>>
  /** Paths reported changed by the index so far. */
  indexChanges: () => Promise<string[]>
  indexStop: () => Promise<void>
  /** Runs a solution in the code runner, as the built app would. */
  runCode: (request: HarnessRunRequest) => Promise<HarnessRunResult>
}

/** The parts of the code runner's request and result the specs use (see src/runner/types.ts). */
export interface HarnessRunRequest {
  lang: 'js' | 'ts' | 'py'
  code: string
  entry: string
  cases: { id: string; args: unknown[]; expected: unknown }[]
}

export interface HarnessRunResult {
  outcome: string
  passed: number
  total: number
  cases: { id: string; status: string; returned?: unknown; output: string }[]
}

declare global {
  interface Window {
    studyDomHarness?: HarnessApi
  }
}
