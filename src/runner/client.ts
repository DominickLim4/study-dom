import frameSource from './frame.ts?sandbox-script'
import { watchSilence } from './liveness'
import {
  clip,
  parseFrameMessage,
  RUN_LIMITS,
  workerKind,
  type FrameMessage,
  type PageMessage,
  type PythonFiles,
  type WireCase,
  type WorkerKind,
} from './protocol'
import type {
  CaseResult,
  CodeError,
  RunLang,
  RunOptions,
  RunOutcome,
  RunProgress,
  RunRequest,
  RunResult,
} from './types'
import { matchesExpected, toReturned } from './value'

// The page side of the runner. It owns one hidden sandbox frame, hands it the runtimes on first use
// of each language, and turns what the frame reports into results. It trusts nothing from the frame:
// every message is checked, and a frame that misbehaves or stops answering is thrown away.

/**
 * The frame's policy: scripts only from this document (by nonce) and from blob: URLs the frame
 * itself creates; eval and WebAssembly for the runtimes; no connections, frames, images, fonts or
 * forms. Workers created from blob: URLs inherit it. Leaving data: out of script-src also keeps
 * Pyodide's check for classic workers (it tries importScripts of a data: URL) from refusing to run.
 */
export function framePolicy(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' blob: 'unsafe-eval' 'wasm-unsafe-eval'`,
    'worker-src blob:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

/** Only scripts may run: no same origin, no forms, popups, navigation of the app or downloads. */
export const FRAME_SANDBOX = 'allow-scripts'

export interface RunnerOptions {
  /** Where the hidden frame is attached; document.body by default. */
  container?: HTMLElement
  /**
   * Silence from the frame after which it counts as dead. The frame speaks at least every
   * FRAME_HEARTBEAT_MS while a run is open, however slow the run or its loading is.
   */
  silenceMs?: number
}

export interface Runner {
  run(request: RunRequest, options?: RunOptions): Promise<RunResult>
  /** Loads a language ahead of the first run (Python takes a while). */
  prepare(lang: RunLang, options?: Pick<RunOptions, 'onProgress'>): Promise<void>
  /** Removes the frame and stops everything running in it. */
  dispose(): void
}

interface Connection {
  iframe: HTMLIFrameElement
  port: MessagePort
  sent: Set<WorkerKind>
  listeners: Map<number, (message: FrameMessage) => void>
  closed: boolean
}

/** How long the page waits for a new frame to say it is ready (time this page was running). */
const CONNECT_SILENCE_MS = 30_000
const DEFAULT_SILENCE_MS = 15_000

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function frameDocument(nonce: string): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${framePolicy(nonce)}">` +
    `<script nonce="${nonce}">${frameSource}</script></head><body></body></html>`
  )
}

let pythonFiles: Promise<PythonFiles> | null = null

/** Python's files are large; a download that stalls longer than this fails (and is retried later). */
const DOWNLOAD_DEADLINE_MS = 300_000

async function download(
  url: string,
  onBytes: (loaded: number, total: number | null) => void,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_DEADLINE_MS) })
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`)
  const length = Number(response.headers.get('content-length'))
  const total = Number.isFinite(length) && length > 0 ? length : null
  if (response.body === null) return response.arrayBuffer()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onBytes(loaded, total)
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes.buffer
}

/** Python's files, downloaded once per page and kept: a new frame gets them without a download. */
function loadPythonFiles(onProgress?: (event: RunProgress) => void): Promise<PythonFiles> {
  if (pythonFiles === null) {
    const loading = (async () => {
      const assets = await import('./assets-py')
      const progress = [
        { loaded: 0, total: null as number | null },
        { loaded: 0, total: null as number | null },
      ]
      const report = () => {
        let total: number | null = 0
        for (const part of progress) {
          total = total === null || part.total === null ? null : total + part.total
        }
        const loaded = progress.reduce((sum, part) => sum + part.loaded, 0)
        onProgress?.({ type: 'loading-python', phase: 'download', loaded, total })
      }
      const track = (index: number) => (loaded: number, total: number | null) => {
        progress[index] = { loaded, total }
        report()
      }
      const [wasm, stdlib] = await Promise.all([
        download(assets.pyodideWasmUrl, track(0)),
        download(assets.pythonStdlibUrl, track(1)),
      ])
      return {
        asm: assets.pyodideAsmSource,
        wasm,
        stdlib,
        lock: assets.pyodideLock,
      }
    })()
    pythonFiles = loading
    // A failed download is tried again on the next run.
    loading.catch(() => {
      if (pythonFiles === loading) pythonFiles = null
    })
  }
  return pythonFiles
}

class RunnerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RunnerError'
  }
}

function blankCase(testCase: RunRequest['cases'][number]): CaseResult {
  return {
    id: testCase.id,
    status: 'not-run',
    expected: testCase.expected,
    output: '',
    outputTruncated: false,
  }
}

function judge(blank: CaseResult, reported: WireCase): CaseResult {
  const result: CaseResult = {
    id: reported.id,
    status: 'error',
    expected: blank.expected,
    output: reported.output,
    outputTruncated: reported.outputTruncated,
    durationMs: reported.durationMs,
  }
  if (reported.error !== undefined) {
    result.error = reported.error
  } else if (reported.value !== undefined) {
    result.returned = toReturned(reported.value)
    result.status = matchesExpected(blank.expected, reported.value) ? 'passed' : 'failed'
  }
  return result
}

const SUMMARIES: Partial<Record<RunOutcome, string>> = {
  timeout: 'The run went past its time limit and was stopped.',
  cancelled: 'The run was stopped.',
  'entry-not-found': 'The solution does not define the entry function.',
}

function checkRequest(request: RunRequest): string | null {
  if (!['js', 'ts', 'py'].includes(request.lang)) return 'unknown language'
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(request.entry)) return 'invalid entry name'
  if (request.code.length > RUN_LIMITS.maxCodeLength) return 'the solution is too long'
  if (request.cases.length > RUN_LIMITS.maxCases) return 'too many cases'
  const ids = new Set(request.cases.map((testCase) => testCase.id))
  if (ids.size !== request.cases.length) return 'case ids repeat'
  return null
}

export function createRunner(options: RunnerOptions = {}): Runner {
  const silenceMs = options.silenceMs ?? DEFAULT_SILENCE_MS
  let connection: Promise<Connection> | null = null
  /** The frame `connection` resolved to, once it did. */
  let connected: Connection | null = null
  let nextId = 1

  function close(target: Connection, reason: string): void {
    if (target.closed) return
    target.closed = true
    target.port.close()
    target.iframe.remove()
    const listeners = [...target.listeners.entries()]
    target.listeners.clear()
    for (const [id, listener] of listeners) {
      listener({ kind: 'done', id, outcome: 'crashed', error: { name: 'Error', message: reason } })
    }
  }

  /** Closes a frame and makes the next run open a new one. */
  function discard(target: Connection, reason: string): void {
    close(target, reason)
    if (connected === target) {
      connected = null
      connection = null
    }
  }

  function connect(): Promise<Connection> {
    if (connection !== null) return connection
    const opening = new Promise<Connection>((resolve, reject) => {
      const iframe = document.createElement('iframe')
      iframe.setAttribute('sandbox', FRAME_SANDBOX)
      iframe.setAttribute('aria-hidden', 'true')
      iframe.tabIndex = -1
      iframe.title = 'Code runner'
      iframe.hidden = true
      iframe.referrerPolicy = 'no-referrer'
      iframe.srcdoc = frameDocument(randomNonce())
      const channel = new MessageChannel()
      const target: Connection = {
        iframe,
        port: channel.port1,
        sent: new Set(),
        listeners: new Map(),
        closed: false,
      }
      const deadline = watchSilence(CONNECT_SILENCE_MS, () => {
        close(target, 'the sandbox did not start')
        reject(new RunnerError('the sandbox did not start'))
      })
      channel.port1.onmessage = (event: MessageEvent) => {
        const message = parseFrameMessage(event.data)
        if (message === null) {
          discard(target, 'the sandbox sent a message the runner does not accept')
          return
        }
        if (message.kind === 'ready') {
          deadline.stop()
          connected = target
          resolve(target)
          return
        }
        target.listeners.get(message.id)?.(message)
      }
      iframe.addEventListener(
        'load',
        () => {
          iframe.contentWindow?.postMessage({ kind: 'connect' }, '*', [channel.port2])
        },
        { once: true },
      )
      ;(options.container ?? document.body).append(iframe)
    })
    connection = opening
    opening.catch(() => {
      if (connection === opening) connection = null
    })
    return opening
  }

  function post(target: Connection, message: PageMessage): void {
    target.port.postMessage(message)
  }

  async function handOver(
    target: Connection,
    kind: WorkerKind,
    onProgress?: (event: RunProgress) => void,
  ): Promise<void> {
    if (target.sent.has(kind)) return
    if (kind === 'js') {
      const { jsWorkerSource } = await import('./assets-js')
      if (!target.sent.has(kind))
        post(target, { kind: 'script', worker: 'js', source: jsWorkerSource })
    } else {
      const [{ pyWorkerSource }, files] = await Promise.all([
        import('./assets-py'),
        loadPythonFiles(onProgress),
      ])
      if (!target.sent.has(kind)) {
        // Copies, not transfers: the page keeps the files for a frame it may have to recreate.
        post(target, { kind: 'python', ...files })
        post(target, { kind: 'script', worker: 'py', source: pyWorkerSource })
      }
    }
    target.sent.add(kind)
  }

  async function prepare(lang: RunLang, prepareOptions: Pick<RunOptions, 'onProgress'> = {}) {
    const target = await connect()
    const kind = workerKind(lang)
    await handOver(target, kind, prepareOptions.onProgress)
    post(target, { kind: 'prepare', worker: kind })
  }

  async function run(request: RunRequest, runOptions: RunOptions = {}): Promise<RunResult> {
    const { signal, onProgress } = runOptions
    const cases = request.cases.map(blankCase)
    let durationMs = 0
    const result = (outcome: RunOutcome, error?: CodeError): RunResult => {
      const value: RunResult = {
        outcome,
        cases,
        passed: cases.filter((testCase) => testCase.status === 'passed').length,
        total: cases.length,
        durationMs,
      }
      const summary =
        error ??
        (SUMMARIES[outcome] === undefined
          ? undefined
          : { name: outcome, message: SUMMARIES[outcome] })
      if (summary !== undefined) value.error = summary
      return value
    }
    const aborted = () => signal?.aborted === true
    const problem = checkRequest(request)
    if (problem !== null) return result('crashed', { name: 'RunnerError', message: problem })
    if (aborted()) return result('cancelled')

    const kind = workerKind(request.lang)
    let target: Connection
    try {
      // Loading (Python's download above all) is not covered by the time limit, but the caller can
      // still stop waiting for it.
      const loading = (async () => {
        const opened = await connect()
        await handOver(opened, kind, onProgress)
        return opened
      })()
      const stopped = new Promise<null>((resolve) => {
        signal?.addEventListener(
          'abort',
          () => {
            resolve(null)
          },
          { once: true },
        )
      })
      const loaded = await Promise.race([loading, stopped])
      if (loaded === null) return result('cancelled')
      if (loaded.closed)
        return result('crashed', { name: 'RunnerError', message: 'the sandbox closed' })
      target = loaded
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return result('crashed', { name: 'RunnerError', message: clip(message, 2000) })
    }
    if (aborted()) return result('cancelled')

    const id = nextId++
    const timeoutMs = Math.min(
      Math.max(1, Math.round(request.timeoutMs ?? RUN_LIMITS.defaultTimeoutMs)),
      RUN_LIMITS.maxTimeoutMs,
    )
    const indexById = new Map(request.cases.map((testCase, index) => [testCase.id, index]))

    return new Promise<RunResult>((resolve) => {
      let startedAt: number | null = null
      // The frame enforces the time limit and watches its workers; the page only checks that the
      // frame itself is alive. Slowness is not silence: the frame keeps speaking while it waits.
      const watchdog = watchSilence(silenceMs, () => {
        settle('crashed', { name: 'RunnerError', message: 'the sandbox stopped answering' })
        discard(target, 'the sandbox stopped answering')
      })
      const settle = (outcome: RunOutcome, error?: CodeError) => {
        watchdog.stop()
        target.listeners.delete(id)
        signal?.removeEventListener('abort', onAbort)
        if (startedAt !== null) durationMs = performance.now() - startedAt
        resolve(result(outcome, error))
      }
      const onAbort = () => {
        if (!target.closed) post(target, { kind: 'cancel', id })
        settle('cancelled')
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      target.listeners.set(id, (message) => {
        watchdog.heard()
        switch (message.kind) {
          case 'alive':
            return
          case 'loading-python':
            onProgress?.({ type: 'loading-python', phase: 'start' })
            return
          case 'started':
            startedAt = performance.now()
            onProgress?.({ type: 'started' })
            return
          case 'case': {
            const index = indexById.get(message.result.id)
            const blank = index === undefined ? undefined : cases[index]
            if (index === undefined || blank?.status !== 'not-run') {
              discard(target, 'the sandbox reported a case twice or one that was not asked for')
              return
            }
            const judged = judge(blank, message.result)
            cases[index] = judged
            onProgress?.({ type: 'case', result: judged })
            return
          }
          case 'done':
            settle(message.outcome, message.error)
            return
          case 'ready':
            return
        }
      })
      const { lang, code, entry } = request
      post(target, {
        kind: 'run',
        id,
        timeoutMs,
        lang,
        code,
        entry,
        cases: request.cases.map(({ id: caseId, args }) => ({ id: caseId, args })),
      })
    })
  }

  return {
    run,
    prepare,
    dispose() {
      const current = connection
      connection = null
      connected = null
      void current?.then(
        (target) => {
          close(target, 'the runner was closed')
        },
        () => undefined,
      )
    },
  }
}
