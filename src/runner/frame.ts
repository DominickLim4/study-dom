import {
  parsePageMessage,
  parseWorkerMessage,
  type FrameMessage,
  type PageMessage,
  type PythonFiles,
  type WorkerKind,
  type WorkerRequest,
  type WorkerRunRequest,
} from './protocol'

// The sandbox frame: an iframe with an opaque origin and a Content-Security-Policy that allows no
// network. It never runs solution code itself; it starts one worker per run, enforces the time
// limit by terminating that worker, and relays checked messages to the page over a private port.

/** How long a worker may take to say 'ready' (Python loads Pyodide first). */
const LOAD_DEADLINE_MS: Record<WorkerKind, number> = { js: 10_000, py: 90_000 }

interface Slot {
  kind: WorkerKind
  worker: Worker
  ready: boolean
  failed: string | null
  /** Called once when the worker is ready or failed to load. */
  onSettled: (() => void) | null
  onMessage: ((message: NonNullable<ReturnType<typeof parseWorkerMessage>>) => void) | null
  onBroken: ((reason: string) => void) | null
}

interface ActiveRun {
  id: number
  slot: Slot
  timer: ReturnType<typeof setTimeout> | null
  /** The time limit runs from the first 'started'; a solution cannot restart it. */
  started: boolean
  /** Messages this run may still receive; a worker that sends more is stopped. */
  budget: number
  caseIds: Set<string>
}

let port: MessagePort | null = null
const scriptUrls: Partial<Record<WorkerKind, string>> = {}
let python: PythonFiles | null = null
const spares: Record<WorkerKind, Slot | undefined> = { js: undefined, py: undefined }
const runs = new Map<number, ActiveRun>()

function toPage(message: FrameMessage): void {
  port?.postMessage(message)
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
    onSettled: null,
    onMessage: null,
    onBroken: null,
  }
  const settle = () => {
    const callback = slot.onSettled
    slot.onSettled = null
    callback?.()
  }
  const breakSlot = (reason: string) => {
    worker.terminate()
    if (!slot.ready && slot.failed === null) {
      slot.failed = reason
      settle()
    }
    slot.onBroken?.(reason)
  }
  worker.addEventListener('message', (event) => {
    const message = parseWorkerMessage(event.data)
    if (message === null) {
      breakSlot('the worker sent a message the runner does not accept')
    } else if (!slot.ready && slot.failed === null) {
      if (message.kind === 'ready') {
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

/** Keeps one loaded worker waiting per language in use, so the next run starts at once. */
function refillSpare(kind: WorkerKind): void {
  if (spares[kind] !== undefined) return
  const slot = spawn(kind)
  if (slot !== null) spares[kind] = slot
}

function finish(run: ActiveRun, message: FrameMessage & { kind: 'done' }): void {
  if (runs.get(run.id) !== run) return
  runs.delete(run.id)
  if (run.timer !== null) clearTimeout(run.timer)
  run.slot.onMessage = null
  run.slot.onBroken = null
  run.slot.worker.terminate()
  toPage(message)
}

function crash(run: ActiveRun, reason: string): void {
  finish(run, {
    kind: 'done',
    id: run.id,
    outcome: 'crashed',
    error: { name: 'Error', message: reason },
  })
}

function startRun(request: PageMessage & { kind: 'run' }): void {
  const kind: WorkerKind = request.lang === 'py' ? 'py' : 'js'
  if (runs.has(request.id)) return
  const slot = takeSlot(kind)
  if (slot === null) {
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
    slot,
    timer: null,
    started: false,
    budget: request.cases.length + 2,
    caseIds: new Set(request.cases.map((testCase) => testCase.id)),
  }
  runs.set(run.id, run)
  slot.onBroken = (reason) => {
    crash(run, reason)
  }
  slot.onMessage = (message) => {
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
  const work: WorkerRunRequest = {
    kind: 'run',
    lang: request.lang,
    code: request.code,
    entry: request.entry,
    cases: request.cases,
  }
  const begin = () => {
    if (runs.get(run.id) !== run) return
    if (run.timer !== null) clearTimeout(run.timer)
    run.timer = null
    if (slot.failed !== null) {
      crash(run, slot.failed)
      return
    }
    slot.worker.postMessage(work)
    refillSpare(kind)
  }
  if (slot.ready) {
    begin()
    return
  }
  if (kind === 'py') toPage({ kind: 'loading-python', id: run.id })
  run.timer = setTimeout(() => {
    crash(run, `the ${kind} runtime did not start in time`)
  }, LOAD_DEADLINE_MS[kind])
  slot.onSettled = begin
  if (slot.failed !== null) begin()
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
      startRun(message)
      return
    case 'cancel': {
      const run = runs.get(message.id)
      if (run !== undefined) finish(run, { kind: 'done', id: run.id, outcome: 'cancelled' })
      return
    }
  }
}

function onWindowMessage(event: MessageEvent): void {
  // The page that created this frame hands over one port, once.
  if (event.source !== window.parent || port !== null) return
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
