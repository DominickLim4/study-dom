import type { JsonValue } from '@/vault'

export type { JsonValue }

/**
 * The languages the runner executes. TypeScript is run after its types are stripped: type errors
 * are not reported, only syntax errors.
 */
export type RunLang = 'js' | 'ts' | 'py'

export interface RunCase {
  id: string
  /** Each case receives fresh copies, so a solution that mutates its arguments affects no other. */
  args: JsonValue[]
  expected: JsonValue
}

export interface RunRequest {
  lang: RunLang
  /** The solution file. It defines `entry` at top level (no `export`). */
  code: string
  entry: string
  cases: RunCase[]
  /**
   * Limit for the whole run, from the moment the solution starts (loading Python is not counted).
   * Defaults to RUN_LIMITS.defaultTimeoutMs.
   */
  timeoutMs?: number
}

export type RunOutcome =
  /** Every case ran (each one passed, failed or threw). */
  | 'completed'
  /** The code does not parse; `error` has the line when the engine gives one. */
  | 'syntax-error'
  /** The code ran but defines no function named `entry`. */
  | 'entry-not-found'
  /** The time limit ended the run; cases that finished keep their results. */
  | 'timeout'
  /** The caller's signal ended the run. */
  | 'cancelled'
  /** The sandbox failed: Python could not load, the worker died or broke the protocol. */
  | 'crashed'

export type CaseStatus = 'passed' | 'failed' | 'error' | 'not-run'

/** What a case returned: JSON when the value is JSON, otherwise a description of it. */
export type Returned = { kind: 'json'; value: JsonValue } | { kind: 'description'; text: string }

export interface CodeError {
  /** 'TypeError', 'ZeroDivisionError', 'SyntaxError'… */
  name: string
  message: string
  /** 1-based line in the solution file, when known. */
  line?: number
  column?: number
  /** The part of the traceback that is in the solution file, when the engine gives one. */
  trace?: string
}

export interface CaseResult {
  id: string
  status: CaseStatus
  expected: JsonValue
  returned?: Returned
  error?: CodeError
  /** Console output (JavaScript) or stdout and stderr (Python) written while the case ran. */
  output: string
  /** True when output was cut at RUN_LIMITS.maxOutputPerCase or the run's total. */
  outputTruncated: boolean
  durationMs?: number
}

export interface RunResult {
  outcome: RunOutcome
  /** In the order of the request. Cases that did not run are 'not-run'. */
  cases: CaseResult[]
  passed: number
  total: number
  /** For 'syntax-error' and 'crashed'; for 'timeout', 'cancelled' and 'entry-not-found' a summary. */
  error?: CodeError
  /** From the solution's start to the end of the run, without loading Python. */
  durationMs: number
}

export type RunProgress =
  /** Python is loaded on first use: downloading (bytes when known), then starting. */
  | { type: 'loading-python'; phase: 'download'; loaded: number; total: number | null }
  | { type: 'loading-python'; phase: 'start' }
  | { type: 'started' }
  | { type: 'case'; result: CaseResult }

export interface RunOptions {
  signal?: AbortSignal
  onProgress?: (event: RunProgress) => void
}

// ---- script mode: a code block run once, top to bottom ----------------------------------------

export interface ScriptRequest {
  lang: RunLang
  /**
   * Run as written. JavaScript and TypeScript may use top-level `await`; Python's last statement,
   * when it is an expression, gives the result's `value`, as in its interactive prompt.
   */
  code: string
  /** As for RunRequest: from the moment the code starts, without loading Python. */
  timeoutMs?: number
}

export type ScriptOutcome =
  /** The code ran to its end. */
  | 'completed'
  /** The code threw; `error` has the message and the line in the code. */
  | 'error'
  | 'syntax-error'
  | 'timeout'
  | 'cancelled'
  | 'crashed'

/** Printed text in the order it was written: console.log/info/debug and stdout, or console.warn/error and stderr. */
export interface OutputChunk {
  stream: 'stdout' | 'stderr'
  text: string
}

export interface ScriptResult {
  outcome: ScriptOutcome
  output: OutputChunk[]
  /** True when output was cut at RUN_LIMITS.maxOutputPerRun characters. */
  outputTruncated: boolean
  /** Python only: the value of a final expression, unless it is None. */
  value?: Returned
  error?: CodeError
  /** From the code's start to its end, without loading Python. */
  durationMs: number
}

export interface ScriptOptions {
  signal?: AbortSignal
  /** Loading Python and the start of the code; a script has no cases. */
  onProgress?: (event: Exclude<RunProgress, { type: 'case' }>) => void
}
