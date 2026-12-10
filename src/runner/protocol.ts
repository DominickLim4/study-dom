import type { CodeError, JsonValue, OutputChunk, RunLang } from './types'
import { isRunValue, type RunValue } from './value'

// Messages between the page, the sandbox frame and its workers. Every side checks what it receives
// with these guards (no library: this file is bundled into the sandbox). Anything that comes from
// the sandbox is data from code we do not trust: checked for shape and size, never turned into HTML.

export const RUN_LIMITS = {
  defaultTimeoutMs: 5000,
  maxTimeoutMs: 60_000,
  maxCodeLength: 1_000_000,
  maxCases: 1000,
  maxOutputPerCase: 20_000,
  maxOutputPerRun: 200_000,
  maxMessage: 2000,
  maxTrace: 6000,
  /** Separate pieces of a script's output (a switch between stdout and stderr starts one). */
  maxOutputChunks: 5000,
} as const

export type WorkerKind = 'js' | 'py'

/**
 * Set on the root of the frame's document when the frame sits in the runner's host document (the
 * web build): the page that hands it its port is then the host's parent, not the frame's own.
 */
export const HOSTED_ATTRIBUTE = 'data-runner-hosted'

/** How often the frame tells the page it is alive while a run is open. */
export const FRAME_HEARTBEAT_MS = 2000

export function workerKind(lang: RunLang): WorkerKind {
  return lang === 'py' ? 'py' : 'js'
}

export interface WireCaseInput {
  id: string
  args: JsonValue[]
}

/** A case as the sandbox reports it; the page adds the expected value and the verdict. */
export interface WireCase {
  id: string
  value?: RunValue
  error?: CodeError
  output: string
  outputTruncated: boolean
  durationMs: number
}

/** A script run as the sandbox reports it. */
export interface WireScript {
  output: OutputChunk[]
  outputTruncated: boolean
  value?: RunValue
  error?: CodeError
  durationMs: number
}

export type WorkerOutcome = 'completed' | 'syntax-error' | 'entry-not-found' | 'crashed'
export type FrameOutcome = WorkerOutcome | 'timeout' | 'cancelled'

export interface PythonFiles {
  /** pyodide.asm.mjs, as text. */
  asm: string
  wasm: ArrayBuffer
  stdlib: ArrayBuffer
  /** A lock file without packages: the runner loads none. */
  lock: { info: Record<string, unknown>; packages: Record<string, never> }
}

export interface WorkerRunRequest {
  kind: 'run'
  lang: RunLang
  code: string
  entry: string
  cases: WireCaseInput[]
}

/** A script: the code runs once, top to bottom. */
export interface WorkerScriptRequest {
  kind: 'run-script'
  lang: RunLang
  code: string
}

/** Frame → worker. */
export type WorkerRequest =
  ({ kind: 'init-py' } & PythonFiles) | WorkerRunRequest | WorkerScriptRequest

/** Worker → frame. */
/** Steps of loading Python, reported as they end: progress, so slowness is not taken for death. */
export const LOAD_STEPS = ['module', 'runtime', 'python'] as const
export type LoadStep = (typeof LOAD_STEPS)[number]

export type WorkerMessage =
  | { kind: 'loading'; step: LoadStep }
  | { kind: 'ready' }
  | { kind: 'load-failed'; message: string }
  | { kind: 'started' }
  | { kind: 'case'; result: WireCase }
  | { kind: 'script-result'; result: WireScript }
  | { kind: 'done'; outcome: WorkerOutcome; error?: CodeError }

/** Page → frame. */
export type PageMessage =
  | { kind: 'script'; worker: WorkerKind; source: string }
  | ({ kind: 'python' } & PythonFiles)
  | { kind: 'prepare'; worker: WorkerKind }
  | ({ id: number; timeoutMs: number } & WorkerRunRequest)
  | ({ id: number; timeoutMs: number } & WorkerScriptRequest)
  | { kind: 'cancel'; id: number }

/** Frame → page. */
export type FrameMessage =
  | { kind: 'ready' }
  | { kind: 'loading-python'; id: number }
  /** Sent every FRAME_HEARTBEAT_MS while a run is open: the frame is alive, whatever the worker does. */
  | { kind: 'alive'; id: number }
  | { kind: 'started'; id: number }
  | { kind: 'case'; id: number; result: WireCase }
  | { kind: 'script-result'; id: number; result: WireScript }
  | { kind: 'done'; id: number; outcome: FrameOutcome; error?: CodeError }

// ---- guards ----------------------------------------------------------------------------------

type Shape = Record<string, unknown>

function record(value: unknown): Shape | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Shape)
    : null
}

/** Only these keys, each one present unless listed as optional. */
function hasKeys(value: Shape, required: readonly string[], optional: readonly string[] = []) {
  const keys = Object.keys(value)
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  )
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max

const ENTRY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u
const LANGS: readonly string[] = ['js', 'ts', 'py']
const WORKER_KINDS: readonly string[] = ['js', 'py']
const WORKER_OUTCOMES: readonly string[] = [
  'completed',
  'syntax-error',
  'entry-not-found',
  'crashed',
]
const FRAME_OUTCOMES: readonly string[] = [...WORKER_OUTCOMES, 'timeout', 'cancelled']

export function isCodeError(value: unknown): value is CodeError {
  const error = record(value)
  if (error === null || !hasKeys(error, ['name', 'message'], ['line', 'column', 'trace'])) {
    return false
  }
  return (
    isText(error['name'], 200) &&
    isText(error['message'], RUN_LIMITS.maxMessage) &&
    (error['line'] === undefined || isCount(error['line'], 10_000_000)) &&
    (error['column'] === undefined || isCount(error['column'], 10_000_000)) &&
    (error['trace'] === undefined || isText(error['trace'], RUN_LIMITS.maxTrace))
  )
}

export function isWireCase(value: unknown): value is WireCase {
  const result = record(value)
  if (
    result === null ||
    !hasKeys(result, ['id', 'output', 'outputTruncated', 'durationMs'], ['value', 'error'])
  ) {
    return false
  }
  const duration = result['durationMs']
  return (
    isText(result['id'], 64) &&
    isText(result['output'], RUN_LIMITS.maxOutputPerCase) &&
    typeof result['outputTruncated'] === 'boolean' &&
    typeof duration === 'number' &&
    Number.isFinite(duration) &&
    duration >= 0 &&
    (result['value'] === undefined) !== (result['error'] === undefined) &&
    (result['value'] === undefined || isRunValue(result['value'])) &&
    (result['error'] === undefined || isCodeError(result['error']))
  )
}

const STREAMS: readonly string[] = ['stdout', 'stderr']

export function isWireScript(value: unknown): value is WireScript {
  const result = record(value)
  if (
    result === null ||
    !hasKeys(result, ['output', 'outputTruncated', 'durationMs'], ['value', 'error'])
  ) {
    return false
  }
  const output = result['output']
  if (!Array.isArray(output) || output.length > RUN_LIMITS.maxOutputChunks) return false
  let length = 0
  for (const item of output as unknown[]) {
    const chunk = record(item)
    if (
      chunk === null ||
      !hasKeys(chunk, ['stream', 'text']) ||
      typeof chunk['stream'] !== 'string' ||
      !STREAMS.includes(chunk['stream']) ||
      typeof chunk['text'] !== 'string'
    ) {
      return false
    }
    length += chunk['text'].length
  }
  const duration = result['durationMs']
  return (
    length <= RUN_LIMITS.maxOutputPerRun &&
    typeof result['outputTruncated'] === 'boolean' &&
    typeof duration === 'number' &&
    Number.isFinite(duration) &&
    duration >= 0 &&
    !(result['value'] !== undefined && result['error'] !== undefined) &&
    (result['value'] === undefined || isRunValue(result['value'])) &&
    (result['error'] === undefined || isCodeError(result['error']))
  )
}

function isScriptRequest(message: Shape): boolean {
  return (
    typeof message['lang'] === 'string' &&
    LANGS.includes(message['lang']) &&
    isText(message['code'], RUN_LIMITS.maxCodeLength)
  )
}

function isCaseInputs(value: unknown): value is WireCaseInput[] {
  if (!Array.isArray(value) || value.length > RUN_LIMITS.maxCases) return false
  return (value as unknown[]).every((item) => {
    const input = record(item)
    return (
      input !== null &&
      hasKeys(input, ['id', 'args']) &&
      isText(input['id'], 64) &&
      Array.isArray(input['args'])
    )
  })
}

function isRunRequest(message: Shape): boolean {
  return (
    typeof message['lang'] === 'string' &&
    LANGS.includes(message['lang']) &&
    isText(message['code'], RUN_LIMITS.maxCodeLength) &&
    typeof message['entry'] === 'string' &&
    ENTRY.test(message['entry']) &&
    isCaseInputs(message['cases'])
  )
}

function isPythonFiles(message: Shape): boolean {
  const lock = record(message['lock'])
  return (
    typeof message['asm'] === 'string' &&
    message['wasm'] instanceof ArrayBuffer &&
    message['stdlib'] instanceof ArrayBuffer &&
    lock !== null &&
    record(lock['info']) !== null &&
    record(lock['packages']) !== null
  )
}

export function parseWorkerRequest(data: unknown): WorkerRequest | null {
  const message = record(data)
  if (message === null) return null
  switch (message['kind']) {
    case 'init-py':
      return hasKeys(message, ['kind', 'asm', 'wasm', 'stdlib', 'lock']) && isPythonFiles(message)
        ? (message as unknown as WorkerRequest)
        : null
    case 'run':
      return hasKeys(message, ['kind', 'lang', 'code', 'entry', 'cases']) && isRunRequest(message)
        ? (message as unknown as WorkerRequest)
        : null
    case 'run-script':
      return hasKeys(message, ['kind', 'lang', 'code']) && isScriptRequest(message)
        ? (message as unknown as WorkerRequest)
        : null
    default:
      return null
  }
}

export function parseWorkerMessage(data: unknown): WorkerMessage | null {
  const message = record(data)
  if (message === null) return null
  let valid = false
  switch (message['kind']) {
    case 'ready':
    case 'started':
      valid = hasKeys(message, ['kind'])
      break
    case 'loading':
      valid =
        hasKeys(message, ['kind', 'step']) &&
        typeof message['step'] === 'string' &&
        (LOAD_STEPS as readonly string[]).includes(message['step'])
      break
    case 'load-failed':
      valid =
        hasKeys(message, ['kind', 'message']) && isText(message['message'], RUN_LIMITS.maxMessage)
      break
    case 'case':
      valid = hasKeys(message, ['kind', 'result']) && isWireCase(message['result'])
      break
    case 'script-result':
      valid = hasKeys(message, ['kind', 'result']) && isWireScript(message['result'])
      break
    case 'done':
      valid =
        hasKeys(message, ['kind', 'outcome'], ['error']) &&
        typeof message['outcome'] === 'string' &&
        WORKER_OUTCOMES.includes(message['outcome']) &&
        (message['error'] === undefined || isCodeError(message['error']))
      break
  }
  return valid ? (message as unknown as WorkerMessage) : null
}

export function parsePageMessage(data: unknown): PageMessage | null {
  const message = record(data)
  if (message === null) return null
  let valid = false
  switch (message['kind']) {
    case 'script':
      valid =
        hasKeys(message, ['kind', 'worker', 'source']) &&
        typeof message['worker'] === 'string' &&
        WORKER_KINDS.includes(message['worker']) &&
        typeof message['source'] === 'string'
      break
    case 'python':
      valid = hasKeys(message, ['kind', 'asm', 'wasm', 'stdlib', 'lock']) && isPythonFiles(message)
      break
    case 'prepare':
      valid =
        hasKeys(message, ['kind', 'worker']) &&
        typeof message['worker'] === 'string' &&
        WORKER_KINDS.includes(message['worker'])
      break
    case 'run':
      valid =
        hasKeys(message, ['kind', 'id', 'timeoutMs', 'lang', 'code', 'entry', 'cases']) &&
        isCount(message['id'], Number.MAX_SAFE_INTEGER) &&
        isCount(message['timeoutMs'], RUN_LIMITS.maxTimeoutMs) &&
        isRunRequest(message)
      break
    case 'run-script':
      valid =
        hasKeys(message, ['kind', 'id', 'timeoutMs', 'lang', 'code']) &&
        isCount(message['id'], Number.MAX_SAFE_INTEGER) &&
        isCount(message['timeoutMs'], RUN_LIMITS.maxTimeoutMs) &&
        isScriptRequest(message)
      break
    case 'cancel':
      valid = hasKeys(message, ['kind', 'id']) && isCount(message['id'], Number.MAX_SAFE_INTEGER)
      break
  }
  return valid ? (message as unknown as PageMessage) : null
}

export function parseFrameMessage(data: unknown): FrameMessage | null {
  const message = record(data)
  if (message === null) return null
  if (message['kind'] === 'ready') return hasKeys(message, ['kind']) ? { kind: 'ready' } : null
  if (!isCount(message['id'], Number.MAX_SAFE_INTEGER)) return null
  let valid = false
  switch (message['kind']) {
    case 'loading-python':
    case 'alive':
    case 'started':
      valid = hasKeys(message, ['kind', 'id'])
      break
    case 'case':
      valid = hasKeys(message, ['kind', 'id', 'result']) && isWireCase(message['result'])
      break
    case 'script-result':
      valid = hasKeys(message, ['kind', 'id', 'result']) && isWireScript(message['result'])
      break
    case 'done':
      valid =
        hasKeys(message, ['kind', 'id', 'outcome'], ['error']) &&
        typeof message['outcome'] === 'string' &&
        FRAME_OUTCOMES.includes(message['outcome']) &&
        (message['error'] === undefined || isCodeError(message['error']))
      break
  }
  return valid ? (message as unknown as FrameMessage) : null
}

/** Text cut to a limit, with a mark when it was cut. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}
