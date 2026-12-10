import { watchSilence, type SilenceWatch } from './liveness'
import {
  FRAME_HEARTBEAT_MS,
  HOSTED_ATTRIBUTE,
  parsePageMessage,
  parseWorkerMessage,
  type FrameMessage,
  type LoadStep,
  type PageMessage,
  type PythonFiles,
  type WorkerKind,
  type WorkerMessage,
  type WorkerRequest,
  type WorkerRunRequest,
  type WorkerScriptRequest,
} from './protocol'

// The sandbox frame: an iframe with an opaque origin and a Content-Security-Policy that allows no
// network. It never runs solution code itself; it starts one worker per run, enforces the time
// limit by terminating that worker, and relays checked messages to the page over a private port.
//
// Loading is judged by progress, not by duration: a worker that is loading reports each step, and
// only silence between steps means it is stuck. A stuck load is abandoned and tried once more
// with a new worker before the run is reported as crashed. A slow machine therefore only waits.

/**
 * Silence while loading after which a worker counts as stuck. The longest single step is Python
 * starting up (a few hundred milliseconds on a laptop); this leaves room for a much slower device.
 */
const LOAD_SILENCE_MS: Record<WorkerKind, number> = { js: 20_000, py: 45_000 }
/** Silence after a worker is given its run and before it says 'started' (it does so at once). */
const START_SILENCE_MS = 20_000
/** Workers a run may try before a load that keeps getting stuck is reported. */
const LOAD_ATTEMPTS = 2

interface Slot {
  kind: WorkerKind
  worker: Worker
  ready: boolean
  failed: string | null
  /** The last loading step the worker reported, for the message when it gets stuck. */
  step: LoadStep | null
  loading: SilenceWatch | null
  /** Called once when the worker is ready or failed to load. */
  onSettled: (() => void) | null
  onMessage: ((message: WorkerMessage) => void) | null
  onBroken: ((reason: string) => void) | null
  /** Stops the worker and marks the slot failed. */
  fail: (reason: string) => void
}

interface ActiveRun {
  id: number
  kind: WorkerKind
  slot: Slot
  timer: ReturnType<typeof setTimeout> | null
  /** The time limit runs from the first 'started'; a solution cannot restart it. */
  started: boolean
  /** Messages this run may still receive; a worker that sends more is stopped. */
  budget: number
  caseIds: Set<string>
  /** A script run expects one 'script-result'; a case run never accepts one. */
  awaitsScript: boolean
  /** From handing the run to a worker until it says 'started'. */
  starting: SilenceWatch | null
}

let port: MessagePort | null = null
const scriptUrls: Partial<Record<WorkerKind, string>> = {}
let python: PythonFiles | null = null
const spares: Record<WorkerKind, Slot | undefined> = { js: undefined, py: undefined }
const runs = new Map<number, ActiveRun>()
let heartbeat: ReturnType<typeof setInterval> | null = null

function toPage(message: FrameMessage): void {
  port?.postMessage(message)
}

/** While any run is open, the page hears from the frame regularly, whatever the workers do. */
function updateHeartbeat(): void {
  if (runs.size > 0 && heartbeat === null) {
    heartbeat = setInterval(() => {
      for (const id of runs.keys()) toPage({ kind: 'alive', id })
    }, FRAME_HEARTBEAT_MS)
  } else if (runs.size === 0 && heartbeat !== null) {
    clearInterval(heartbeat)
    heartbeat = null
  }
}

function spawn(kind: WorkerKind): Slot | null {
  const url = scriptUrls[kind]
  if (url === undefined || (kind === 'py' && python === null)) return null
  const worker = new Worker(url, { name: `runner-${kind}` })
  const slot: Slot = {
    kind,
    worker,
    ready: false,
    failed: null,
    step: null,
    loading: null,
    onSettled: null,
    onMessage: null,
    onBroken: null,
    fail: () => undefined,
  }
  const settle = () => {
    slot.loading?.stop()
    slot.loading = null
    const callback = slot.onSettled
    slot.onSettled = null
    callback?.()
  }
  const breakSlot = (reason: string) => {
    worker.terminate()
    if (slot.failed !== null) return
    // A worker that dies after loading (even a spare, while idle) is never handed a run.
    slot.failed = reason
    if (!slot.ready) settle()
    slot.onBroken?.(reason)
  }
  slot.fail = breakSlot
  slot.loading = watchSilence(LOAD_SILENCE_MS[kind], () => {
    const after = slot.step === null ? 'before its first step' : `after step '${slot.step}'`
    breakSlot(`the ${kind} runtime stopped loading ${after}`)
  })
  worker.addEventListener('message', (event) => {
    const message = parseWorkerMessage(event.data)
    if (message === null) {
      breakSlot('the worker sent a message the runner does not accept')
    } else if (!slot.ready && slot.failed === null) {
      if (message.kind === 'loading') {
        slot.step = message.step
        slot.loading?.heard()
      } else if (message.kind === 'ready') {
        slot.ready = true
        settle()
      } else if (message.kind === 'load-failed') {
        breakSlot(message.message)
      } else {
        breakSlot('the worker spoke before it was ready')
      }
    } else if (slot.onMessage !== null) {
      slot.onMessage(message)
    } else {
      breakSlot('the worker spoke out of turn')
    }
  })
  // An error event here means the worker script itself failed: the workers swallow the ones the
  // solution leaves behind.
  worker.addEventListener('error', (event) => {
    event.preventDefault()
    breakSlot(event.message ? `the worker failed: ${event.message}` : 'the worker failed to start')
  })
  worker.addEventListener('messageerror', () => {
    breakSlot('a message from the worker could not be read')
  })
  if (kind === 'py' && python !== null) {
    const init: WorkerRequest = { kind: 'init-py', ...python }
    worker.postMessage(init)
  }
  return slot
}

function takeSlot(kind: WorkerKind): Slot | null {
  const spare = spares[kind]
  spares[kind] = undefined
  if (spare?.failed === null) return spare
  spare?.worker.terminate()
  return spawn(kind)
}

/**
 * Keeps one loaded worker waiting per language in use, so the next run starts at once. It is
 * prepared between runs, not during one: on a small machine it would compete with the solution.
 */
function refillSpare(kind: WorkerKind): void {
  if (spares[kind] !== undefined) return
  const slot = spawn(kind)
  if (slot !== null) spares[kind] = slot
}

function finish(run: ActiveRun, message: FrameMessage & { kind: 'done' }): void {
  if (runs.get(run.id) !== run) return
  runs.delete(run.id)
  updateHeartbeat()
  if (run.timer !== null) clearTimeout(run.timer)
  run.starting?.stop()
  run.slot.onMessage = null
  run.slot.onBroken = null
  run.slot.onSettled = null
  run.slot.loading?.stop()
  run.slot.worker.terminate()
  toPage(message)
  refillSpare(run.kind)
}

function crash(run: ActiveRun, reason: string): void {
  finish(run, {
    kind: 'done',
    id: run.id,
    outcome: 'crashed',
    error: { name: 'Error', message: reason },
  })
}

function startRun(request: PageMessage & { kind: 'run' | 'run-script' }): void {
  const kind: WorkerKind = request.lang === 'py' ? 'py' : 'js'
  if (runs.has(request.id)) return
  const first = takeSlot(kind)
  if (first === null) {
    toPage({
      kind: 'done',
      id: request.id,
      outcome: 'crashed',
      error: { name: 'Error', message: `the ${kind} runtime was not handed to the sandbox` },
    })
    return
  }
  const run: ActiveRun = {
    id: request.id,
    kind,
    slot: first,
    timer: null,
    started: false,
    // started, each case or the script's result, done.
    budget: (request.kind === 'run' ? request.cases.length : 1) + 2,
    caseIds: new Set(request.kind === 'run' ? request.cases.map((testCase) => testCase.id) : []),
    awaitsScript: request.kind === 'run-script',
    starting: null,
  }
  runs.set(run.id, run)
  updateHeartbeat()
  const onMessage = (message: WorkerMessage) => {
    run.budget -= 1
    if (run.budget < 0) {
      crash(run, 'the worker sent more messages than the run allows')
      return
    }
    switch (message.kind) {
      case 'started':
        if (run.started) {
          crash(run, 'the worker started twice')
          return
        }
        run.started = true
        run.starting?.stop()
        run.starting = null
        run.timer = setTimeout(() => {
          finish(run, { kind: 'done', id: run.id, outcome: 'timeout' })
        }, request.timeoutMs)
        toPage({ kind: 'started', id: run.id })
        return
      case 'case':
        if (!run.caseIds.delete(message.result.id)) {
          crash(run, 'the worker reported a case that was not asked for')
          return
        }
        toPage({ kind: 'case', id: run.id, result: message.result })
        return
      case 'script-result':
        if (!run.awaitsScript) {
          crash(run, 'the worker reported a script result that was not asked for')
          return
        }
        run.awaitsScript = false
        toPage({ kind: 'script-result', id: run.id, result: message.result })
        return
      case 'done': {
        const done: FrameMessage & { kind: 'done' } = {
          kind: 'done',
          id: run.id,
          outcome: message.outcome,
        }
        if (message.error !== undefined) done.error = message.error
        finish(run, done)
        return
      }
      default:
        crash(run, 'the worker spoke out of turn')
    }
  }
  const work: WorkerRunRequest | WorkerScriptRequest =
    request.kind === 'run'
      ? {
          kind: 'run',
          lang: request.lang,
          code: request.code,
          entry: request.entry,
          cases: request.cases,
        }
      : { kind: 'run-script', lang: request.lang, code: request.code }
  let attempts = 1
  const assign = (slot: Slot) => {
    run.slot = slot
    slot.onMessage = onMessage
    slot.onBroken = (reason) => {
      // Before 'started' a failed worker is replaced like a failed load; after it, the run crashed.
      if (!slot.ready) return
      if (run.started) crash(run, reason)
      else retryOrCrash(reason)
    }
    const retryOrCrash = (reason: string) => {
      run.starting?.stop()
      run.starting = null
      const retry = attempts < LOAD_ATTEMPTS ? spawn(kind) : null
      if (retry === null) {
        crash(run, reason)
        return
      }
      attempts += 1
      assign(retry)
    }
    const begin = () => {
      if (runs.get(run.id) !== run || run.slot !== slot) return
      if (slot.failed === null) {
        slot.worker.postMessage(work)
        run.starting = watchSilence(START_SILENCE_MS, () => {
          slot.fail(`the ${kind} worker did not start the run`)
        })
        return
      }
      retryOrCrash(slot.failed)
    }
    if (slot.ready || slot.failed !== null) begin()
    else slot.onSettled = begin
  }
  if (kind === 'py' && !first.ready) toPage({ kind: 'loading-python', id: run.id })
  assign(first)
}

function handle(message: PageMessage): void {
  switch (message.kind) {
    case 'script':
      scriptUrls[message.worker] ??= URL.createObjectURL(
        new Blob([message.source], { type: 'text/javascript' }),
      )
      return
    case 'python':
      python ??= {
        asm: message.asm,
        wasm: message.wasm,
        stdlib: message.stdlib,
        lock: message.lock,
      }
      return
    case 'prepare':
      refillSpare(message.worker)
      return
    case 'run':
    case 'run-script':
      startRun(message)
      return
    case 'cancel': {
      const run = runs.get(message.id)
      if (run !== undefined) finish(run, { kind: 'done', id: run.id, outcome: 'cancelled' })
      return
    }
  }
}

/**
 * The app's page: the frame's parent, or the parent of the runner's host document when the frame
 * sits in one (the web build; its document says so). The frame cannot read where its parents are
 * from (its origin is opaque); it is told by the page that wrote its document.
 */
const page = document.documentElement.hasAttribute(HOSTED_ATTRIBUTE)
  ? window.parent.parent
  : window.parent

function onWindowMessage(event: MessageEvent): void {
  // The page that created this frame hands over one port, once.
  if (event.source !== page || port !== null) return
  const received = event.ports[0]
  if (received === undefined) return
  window.removeEventListener('message', onWindowMessage)
  port = received
  port.onmessage = (portEvent: MessageEvent) => {
    const message = parsePageMessage(portEvent.data)
    if (message !== null) handle(message)
  }
  toPage({ kind: 'ready' })
}

window.addEventListener('message', onWindowMessage)
