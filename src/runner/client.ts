import frameSource from './frame.ts?sandbox-script'
import frameFile from 'virtual:runner-frame-file'
import hostFile from 'virtual:runner-host-file'
import { frameContentPolicy } from './frame-policy'
import { watchSilence } from './liveness'
import {
  clip,
  HOSTED_ATTRIBUTE,
  parseFrameMessage,
  RUN_LIMITS,
  workerKind,
  type FrameMessage,
  type FrameOutcome,
  type PageMessage,
  type PythonFiles,
  type WireCase,
  type WireScript,
  type WorkerKind,
} from './protocol'
import type {
  CaseResult,
  CodeError,
  RunLang,
  RunOptions,
  RunProgress,
  RunRequest,
  RunResult,
  ScriptOptions,
  ScriptRequest,
  ScriptResult,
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
  return frameContentPolicy(`'nonce-${nonce}'`)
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
  /** Runs a code block once, top to bottom, and returns what it printed. */
  runScript(request: ScriptRequest, options?: ScriptOptions): Promise<ScriptResult>
  /** Loads a language ahead of the first run (Python takes a while). */
  prepare(lang: RunLang, options?: Pick<RunOptions, 'onProgress'>): Promise<void>
  /** Removes the frame and stops everything running in it. */
  dispose(): void
}

interface Connection {
  /** What was attached to the container: the frame, or the host document it sits in. */
  outer: HTMLIFrameElement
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

/** The frame's document; `hosted` when it is created in the runner's host document. */
function frameDocument(nonce: string, hosted: boolean): string {
  return (
    `<!doctype html><html${hosted ? ` ${HOSTED_ATTRIBUTE}` : ''}><head><meta charset="utf-8">` +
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

const SUMMARIES: Partial<Record<FrameOutcome, string>> = {
  timeout: 'The run went past its time limit and was stopped.',
  cancelled: 'The run was stopped.',
  'entry-not-found': 'The solution does not define the entry function.',
}

function summaryOf(outcome: FrameOutcome): CodeError | undefined {
  const message = SUMMARIES[outcome]
  return message === undefined ? undefined : { name: outcome, message }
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
    target.outer.remove()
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
      const container = options.container ?? document.body
      const hidden = (frame: HTMLIFrameElement) => {
        frame.setAttribute('aria-hidden', 'true')
        frame.tabIndex = -1
        frame.title = 'Code runner'
        frame.hidden = true
      }
      // The web build's page has a policy without eval, which a frame built in place would
      // inherit: there the frame is created inside a document of the app whose policy is the
      // frame's own (see hostFile). That document runs nothing; the frame stays sandboxed.
      const hostUrl = hostFile === null ? null : new URL(hostFile, document.baseURI).href
      const host = hostUrl === null ? null : document.createElement('iframe')
      const channel = new MessageChannel()
      const target: Connection = {
        outer: host ?? document.createElement('iframe'),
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
      const openFrame = (iframe: HTMLIFrameElement, parent: HTMLElement, hosted: boolean) => {
        iframe.setAttribute('sandbox', FRAME_SANDBOX)
        hidden(iframe)
        iframe.referrerPolicy = 'no-referrer'
        // A build may serve the frame as a file of its own, under its own policy (see frameFile).
        if (frameFile === null) iframe.srcdoc = frameDocument(randomNonce(), hosted)
        else iframe.src = frameFile
        iframe.addEventListener(
          'load',
          () => {
            iframe.contentWindow?.postMessage({ kind: 'connect' }, '*', [channel.port2])
          },
          { once: true },
        )
        parent.append(iframe)
      }
      if (host === null || hostUrl === null) {
        openFrame(target.outer, container, false)
        return
      }
      hidden(host)
      host.src = hostUrl
      host.addEventListener(
        'load',
        () => {
          if (target.closed) return
          // Created by the host document, so that it is the document the frame inherits from.
          const place = host.contentDocument
          const body: HTMLElement | null = place?.body ?? null
          if (place === null || body === null) {
            deadline.stop()
            close(target, 'the sandbox did not start')
            reject(new RunnerError('the sandbox did not start'))
            return
          }
          openFrame(place.createElement('iframe'), body, true)
        },
        { once: true },
      )
      container.append(host)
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

  /** How a run ended, as the frame reported it (or the page decided, for a dead frame). */
  interface Ending {
    outcome: FrameOutcome
    error?: CodeError
    /** From the code's start to the end, without loading. */
    durationMs: number
  }

  /**
   * Hands one run to the frame and follows it to its end. `report` receives each case or script
   * result and returns false when it is one the run did not ask for.
   */
  async function execute(
    lang: RunLang,
    timeoutMs: number | undefined,
    work: (id: number, timeoutMs: number) => PageMessage,
    runOptions: RunOptions,
    report: (message: FrameMessage & { kind: 'case' | 'script-result' }) => boolean,
  ): Promise<Ending> {
    const { signal, onProgress } = runOptions
    const aborted = () => signal?.aborted === true
    if (aborted()) return { outcome: 'cancelled', durationMs: 0 }
    const kind = workerKind(lang)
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
      if (loaded === null) return { outcome: 'cancelled', durationMs: 0 }
      if (loaded.closed) {
        return {
          outcome: 'crashed',
          error: { name: 'RunnerError', message: 'the sandbox closed' },
          durationMs: 0,
        }
      }
      target = loaded
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        outcome: 'crashed',
        error: { name: 'RunnerError', message: clip(message, 2000) },
        durationMs: 0,
      }
    }
    if (aborted()) return { outcome: 'cancelled', durationMs: 0 }

    const id = nextId++
    const limit = Math.min(
      Math.max(1, Math.round(timeoutMs ?? RUN_LIMITS.defaultTimeoutMs)),
      RUN_LIMITS.maxTimeoutMs,
    )
    return new Promise<Ending>((resolve) => {
      let startedAt: number | null = null
      // The frame enforces the time limit and watches its workers; the page only checks that the
      // frame itself is alive. Slowness is not silence: the frame keeps speaking while it waits.
      const watchdog = watchSilence(silenceMs, () => {
        settle('crashed', { name: 'RunnerError', message: 'the sandbox stopped answering' })
        discard(target, 'the sandbox stopped answering')
      })
      const settle = (outcome: FrameOutcome, error?: CodeError) => {
        watchdog.stop()
        target.listeners.delete(id)
        signal?.removeEventListener('abort', onAbort)
        const ending: Ending = {
          outcome,
          durationMs: startedAt === null ? 0 : performance.now() - startedAt,
        }
        if (error !== undefined) ending.error = error
        resolve(ending)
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
          case 'ready':
            return
          case 'loading-python':
            onProgress?.({ type: 'loading-python', phase: 'start' })
            return
          case 'started':
            startedAt = performance.now()
            onProgress?.({ type: 'started' })
            return
          case 'case':
          case 'script-result':
            if (!report(message)) {
              discard(target, 'the sandbox reported a result that was not asked for')
            }
            return
          case 'done':
            settle(message.outcome, message.error)
            return
        }
      })
      post(target, work(id, limit))
    })
  }

  async function run(request: RunRequest, runOptions: RunOptions = {}): Promise<RunResult> {
    const cases = request.cases.map(blankCase)
    const result = (ending: Ending): RunResult => {
      const value: RunResult = {
        outcome: ending.outcome,
        cases,
        passed: cases.filter((testCase) => testCase.status === 'passed').length,
        total: cases.length,
        durationMs: ending.durationMs,
      }
      const summary = ending.error ?? summaryOf(ending.outcome)
      if (summary !== undefined) value.error = summary
      return value
    }
    const problem = checkRequest(request)
    if (problem !== null) {
      return result({
        outcome: 'crashed',
        error: { name: 'RunnerError', message: problem },
        durationMs: 0,
      })
    }
    const indexById = new Map(request.cases.map((testCase, index) => [testCase.id, index]))
    const { lang, code, entry } = request
    const ending = await execute(
      lang,
      request.timeoutMs,
      (id, timeoutMs) => ({
        kind: 'run',
        id,
        timeoutMs,
        lang,
        code,
        entry,
        cases: request.cases.map(({ id: caseId, args }) => ({ id: caseId, args })),
      }),
      runOptions,
      (message) => {
        if (message.kind !== 'case') return false
        const index = indexById.get(message.result.id)
        const blank = index === undefined ? undefined : cases[index]
        if (index === undefined || blank?.status !== 'not-run') return false
        const judged = judge(blank, message.result)
        cases[index] = judged
        runOptions.onProgress?.({ type: 'case', result: judged })
        return true
      },
    )
    return result(ending)
  }

  async function runScript(
    request: ScriptRequest,
    runOptions: ScriptOptions = {},
  ): Promise<ScriptResult> {
    let reported: WireScript | null = null
    const result = (ending: Ending): ScriptResult => {
      const value: ScriptResult = {
        outcome: ending.outcome === 'entry-not-found' ? 'crashed' : ending.outcome,
        output: reported?.output ?? [],
        outputTruncated: reported?.outputTruncated ?? false,
        durationMs: reported?.durationMs ?? ending.durationMs,
      }
      if (value.outcome === 'completed' && reported?.error !== undefined) value.outcome = 'error'
      if (reported?.value !== undefined) value.value = toReturned(reported.value)
      const error = reported?.error ?? ending.error ?? summaryOf(ending.outcome)
      if (error !== undefined) value.error = error
      return value
    }
    if (!['js', 'ts', 'py'].includes(request.lang)) {
      return result({
        outcome: 'crashed',
        error: { name: 'RunnerError', message: 'unknown language' },
        durationMs: 0,
      })
    }
    if (request.code.length > RUN_LIMITS.maxCodeLength) {
      return result({
        outcome: 'crashed',
        error: { name: 'RunnerError', message: 'the code is too long' },
        durationMs: 0,
      })
    }
    const { lang, code } = request
    const options: RunOptions = {}
    if (runOptions.signal !== undefined) options.signal = runOptions.signal
    const onProgress = runOptions.onProgress
    if (onProgress !== undefined) {
      options.onProgress = (event) => {
        if (event.type !== 'case') onProgress(event)
      }
    }
    const ending = await execute(
      lang,
      request.timeoutMs,
      (id, timeoutMs) => ({ kind: 'run-script', id, timeoutMs, lang, code }),
      options,
      (message) => {
        if (message.kind !== 'script-result' || reported !== null) return false
        reported = message.result
        return true
      },
    )
    return result(ending)
  }

  return {
    run,
    runScript,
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
