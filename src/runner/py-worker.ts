import { loadPyodide, type PyodideAPI } from 'pyodide'
import {
  clip,
  parseWorkerRequest,
  RUN_LIMITS,
  type PythonFiles,
  type WireCase,
  type WireScript,
  type WorkerRunRequest,
  type WorkerScriptRequest,
} from './protocol'
import runtimeSource from './runtime.py?raw'
import type { CodeError } from './types'
import type { RunValue } from './value'
import { errorMessage, now, OutputBuffer, send, swallowStrayErrors } from './worker-common'

// Worker for Python, started inside the sandbox frame. It loads Pyodide from files the page handed
// over (the sandbox has no network at all), says 'ready', and then serves a single run.

/** A made-up address: Pyodide's own requests for its files are answered from memory. */
const INDEX_URL = 'https://pyodide.invalid/'

type CreatePyodideModule = NonNullable<
  NonNullable<Parameters<typeof loadPyodide>[0]>['createPyodideModule']
>

/** The few methods of a Python dict proxy used here. */
interface PyNamespace {
  get(key: string): unknown
}

interface Runtime {
  pyodide: PyodideAPI
  compile: (source: string) => string
  runCase: (entry: string, argsJson: string) => string
  runScript: (source: string) => string
}

/** Pyodide fetches its wasm and standard library by URL; those two are served from memory. */
async function withFilesInMemory<T>(files: PythonFiles, load: () => Promise<T>): Promise<T> {
  const served = new Map<string, [ArrayBuffer, string]>([
    [`${INDEX_URL}pyodide.asm.wasm`, [files.wasm, 'application/wasm']],
    [`${INDEX_URL}python_stdlib.zip`, [files.stdlib, 'application/zip']],
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const file = served.get(url)
    if (file === undefined) return realFetch(input, init)
    return Promise.resolve(new Response(file[0], { headers: { 'content-type': file[1] } }))
  }
  try {
    return await load()
  } finally {
    globalThis.fetch = realFetch
  }
}

async function loadRuntime(files: PythonFiles): Promise<Runtime> {
  // pyodide.asm.mjs is a module: imported from a blob URL made here (the sandbox's CSP allows
  // blob: scripts and nothing from the network).
  const asmUrl = URL.createObjectURL(new Blob([files.asm], { type: 'text/javascript' }))
  let pyodide: PyodideAPI
  try {
    const asm = (await import(/* @vite-ignore */ asmUrl)) as { default: CreatePyodideModule }
    send({ kind: 'loading', step: 'module' })
    pyodide = await withFilesInMemory(files, () =>
      loadPyodide({
        indexURL: INDEX_URL,
        lockFileContents: files.lock as never,
        createPyodideModule: asm.default,
        env: {},
        stdout: () => undefined,
        stderr: () => undefined,
        // Called once the wasm runtime is instantiated, before Python itself starts.
        fsInit: () => {
          send({ kind: 'loading', step: 'runtime' })
          return Promise.resolve()
        },
      }),
    )
    send({ kind: 'loading', step: 'python' })
  } finally {
    URL.revokeObjectURL(asmUrl)
  }
  // input() ends with EOFError instead of waiting for a terminal that does not exist.
  pyodide.setStdin({ stdin: () => null })
  const makeDict = (pyodide.globals as unknown as PyNamespace).get('dict') as () => PyNamespace
  const namespace = makeDict()
  pyodide.runPython(runtimeSource, { globals: namespace as never })
  return {
    pyodide,
    compile: namespace.get('compile_solution') as Runtime['compile'],
    runCase: namespace.get('run_case') as Runtime['runCase'],
    runScript: namespace.get('run_script') as Runtime['runScript'],
  }
}

const SPECIAL: Record<string, number> = {
  NaN: Number.NaN,
  Infinity: Number.POSITIVE_INFINITY,
  '-Infinity': Number.NEGATIVE_INFINITY,
}

/** JSON from runtime.py back to a RunValue: non-finite floats travel as names. */
function parseEncoded(json: string): unknown {
  return JSON.parse(json, (_key, value: unknown) => {
    if (typeof value === 'object' && value !== null && 'special' in value) {
      const name = value.special
      return { type: 'number', value: typeof name === 'string' ? (SPECIAL[name] ?? NaN) : NaN }
    }
    return value
  })
}

function attachOutput(pyodide: PyodideAPI, output: OutputBuffer): void {
  const writer = (stream: 'stdout' | 'stderr') => {
    const decoder = new TextDecoder()
    return {
      write(buffer: Uint8Array) {
        output.write(decoder.decode(buffer, { stream: true }), stream)
        return buffer.length
      },
    }
  }
  pyodide.setStdout(writer('stdout'))
  pyodide.setStderr(writer('stderr'))
}

/** Pyodide cannot continue after a fatal error (a stack overflow in wasm, out of memory). */
function isFatal(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { pyodide_fatal_error?: unknown }).pyodide_fatal_error === true
  )
}

function runCases(runtime: Runtime, request: WorkerRunRequest): void {
  send({ kind: 'started' })
  const compiled = JSON.parse(runtime.compile(request.code)) as {
    ok?: true
    error?: WireCase['error']
  }
  if (compiled.error !== undefined) {
    send({ kind: 'done', outcome: 'syntax-error', error: compiled.error })
    return
  }
  const output = new OutputBuffer()
  attachOutput(runtime.pyodide, output)
  for (const [index, testCase] of request.cases.entries()) {
    output.startCase()
    const started = now()
    let reply: string
    try {
      reply = runtime.runCase(request.entry, JSON.stringify(testCase.args))
    } catch (error) {
      const durationMs = now() - started
      const message = clip(errorMessage(error), RUN_LIMITS.maxMessage)
      send({
        kind: 'case',
        result: {
          id: testCase.id,
          error: { name: 'PythonCrash', message },
          ...output.take(),
          durationMs,
        },
      })
      send({
        kind: 'done',
        outcome: 'crashed',
        error: {
          name: 'PythonCrash',
          message: isFatal(error) ? `Python stopped: ${message}` : message,
        },
      })
      return
    }
    const durationMs = now() - started
    const parsed = parseEncoded(reply) as {
      value?: RunValue
      error?: WireCase['error']
      missing?: true
    }
    if (parsed.missing === true && index === 0) {
      send({ kind: 'done', outcome: 'entry-not-found' })
      return
    }
    const result: WireCase =
      parsed.value !== undefined
        ? { id: testCase.id, value: parsed.value, ...output.take(), durationMs }
        : {
            id: testCase.id,
            error: parsed.error ?? {
              name: 'TypeError',
              message: `${request.entry} is not a function`,
            },
            ...output.take(),
            durationMs,
          }
    send({ kind: 'case', result })
  }
  send({ kind: 'done', outcome: 'completed' })
}

function runScript(runtime: Runtime, request: WorkerScriptRequest): void {
  send({ kind: 'started' })
  const output = new OutputBuffer(RUN_LIMITS.maxOutputPerRun, RUN_LIMITS.maxOutputPerRun)
  attachOutput(runtime.pyodide, output)
  const started = now()
  let reply: string
  try {
    reply = runtime.runScript(request.code)
  } catch (error) {
    const message = clip(errorMessage(error), RUN_LIMITS.maxMessage)
    send({
      kind: 'script-result',
      result: {
        ...output.takeChunks(),
        error: { name: 'PythonCrash', message },
        durationMs: now() - started,
      },
    })
    send({
      kind: 'done',
      outcome: 'crashed',
      error: {
        name: 'PythonCrash',
        message: isFatal(error) ? `Python stopped: ${message}` : message,
      },
    })
    return
  }
  const durationMs = now() - started
  const parsed = parseEncoded(reply) as {
    syntax?: CodeError
    error?: CodeError
    value?: RunValue
  }
  if (parsed.syntax !== undefined) {
    send({ kind: 'done', outcome: 'syntax-error', error: parsed.syntax })
    return
  }
  const result: WireScript = { ...output.takeChunks(), durationMs }
  if (parsed.error !== undefined) result.error = parsed.error
  else if (parsed.value !== undefined) result.value = parsed.value
  send({ kind: 'script-result', result })
  send({ kind: 'done', outcome: 'completed' })
}

let runtime: Promise<Runtime> | null = null

swallowStrayErrors()
globalThis.onmessage = (event: MessageEvent) => {
  const request = parseWorkerRequest(event.data)
  if (request?.kind === 'init-py' && runtime === null) {
    runtime = loadRuntime(request)
    runtime.then(
      () => {
        send({ kind: 'ready' })
      },
      (error: unknown) => {
        send({ kind: 'load-failed', message: clip(errorMessage(error), RUN_LIMITS.maxMessage) })
      },
    )
    return
  }
  globalThis.onmessage = null
  if ((request?.kind !== 'run' && request?.kind !== 'run-script') || runtime === null) {
    send({ kind: 'done', outcome: 'crashed', error: { name: 'Error', message: 'bad request' } })
    return
  }
  runtime
    .then((loaded) => {
      if (request.kind === 'run') runCases(loaded, request)
      else runScript(loaded, request)
    })
    .catch((error: unknown) => {
      send({
        kind: 'done',
        outcome: 'crashed',
        error: { name: 'Error', message: clip(errorMessage(error), RUN_LIMITS.maxMessage) },
      })
    })
}
