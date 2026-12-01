import { transform } from 'sucrase'
import { encodeJs } from './encode-js'
import {
  clip,
  parseWorkerRequest,
  RUN_LIMITS,
  type WireCase,
  type WireScript,
  type WorkerRunRequest,
  type WorkerScriptRequest,
} from './protocol'
import type { CodeError } from './types'
import { formatValue } from './value'
import { errorMessage, now, OutputBuffer, send, swallowStrayErrors } from './worker-common'

// Worker for JavaScript and TypeScript, started inside the sandbox frame for a single run.
// TypeScript is stripped of its types by Sucrase (which keeps line numbers); type errors are not
// checked. The solution's top level is evaluated again for every case, so state kept in its own
// variables does not leak between cases (globals it writes on purpose do).
// A script (a code block run once) is wrapped in an async function, so top-level `await` works;
// a top-level `return` is accepted there too, and ends the script.

const SOURCE_NAME = 'solution.js'
/** The solution is wrapped in a function that starts on the line before it. */
const LINE_OFFSET = 1

const evaluate = globalThis.eval
const clone = globalThis.structuredClone

interface Location {
  line?: number
  column?: number
}

/** Location from the engine's own error properties (Firefox and WebKit have them for eval). */
function engineLocation(error: Error): Location {
  const props = error as unknown as { lineNumber?: unknown; line?: unknown; columnNumber?: unknown }
  const line = typeof props.lineNumber === 'number' ? props.lineNumber : props.line
  const location: Location = {}
  if (typeof line === 'number' && line > LINE_OFFSET) location.line = line - LINE_OFFSET
  return location
}

const FRAME = new RegExp(`${SOURCE_NAME.replace('.', '\\.')}:(\\d+)(?::(\\d+))?`, 'u')

/** The frames of a stack that are in the solution, as 'name line N'. */
function solutionFrames(stack: string): { first: Location; trace: string } {
  const first: Location = {}
  const lines: string[] = []
  for (const raw of stack.split('\n')) {
    const match = FRAME.exec(raw)
    if (match === null) continue
    const line = Number(match[1]) - LINE_OFFSET
    if (line < 1) continue
    if (first.line === undefined) {
      first.line = line
      if (match[2] !== undefined) first.column = Number(match[2])
    }
    // V8: '    at name (solution.js:3:5)'; SpiderMonkey and JavaScriptCore: 'name@solution.js:3:5'.
    const v8 = /^\s*at (?:async )?([^\s(]+) \(/u.exec(raw)
    const other = /^([^@\s]*)@/u.exec(raw)
    const name = v8?.[1] ?? other?.[1] ?? ''
    if (lines.length < 20) lines.push(`${name === '' ? '(top level)' : name} line ${String(line)}`)
  }
  return { first, trace: lines.join('\n') }
}

function codeError(thrown: unknown): CodeError {
  if (thrown instanceof Error) {
    // A solution can set name and message to anything; only text is kept.
    const { name, message } = thrown as { name: unknown; message: unknown }
    const error: CodeError = {
      name: clip(typeof name === 'string' && name !== '' ? name : 'Error', 200),
      message: clip(typeof message === 'string' ? message : '', RUN_LIMITS.maxMessage),
    }
    const { first, trace } = solutionFrames(typeof thrown.stack === 'string' ? thrown.stack : '')
    const location = first.line === undefined ? engineLocation(thrown) : first
    if (location.line !== undefined) error.line = location.line
    if (location.column !== undefined) error.column = location.column
    if (trace !== '') error.trace = clip(trace, RUN_LIMITS.maxTrace)
    return error
  }
  return {
    name: 'Thrown value',
    message: clip(formatValue(encodeJs(thrown, { maxNodes: 200 })), RUN_LIMITS.maxMessage),
  }
}

function syntaxError(thrown: unknown): CodeError {
  // Sucrase: SyntaxError with loc {line, column} and ' (line:column)' at the end of the message.
  const loc = (thrown as { loc?: { line?: unknown; column?: unknown } } | null)?.loc
  if (thrown instanceof SyntaxError && typeof loc?.line === 'number') {
    const error: CodeError = {
      name: 'SyntaxError',
      message: clip(thrown.message.replace(/ \(\d+:\d+\)$/u, ''), RUN_LIMITS.maxMessage),
      line: loc.line,
    }
    if (typeof loc.column === 'number') error.column = loc.column
    return error
  }
  if (thrown instanceof Error) {
    const error: CodeError = { name: thrown.name, message: clip(thrown.message, 2000) }
    const location = engineLocation(thrown)
    if (location.line !== undefined) error.line = location.line
    return error
  }
  return { name: 'SyntaxError', message: String(thrown) }
}

type Factory = () => unknown

/** Parses (and for TypeScript strips) the code: the code to run, or its syntax error. */
function prepare(request: {
  lang: WorkerRunRequest['lang']
  code: string
}): { code: string } | { error: CodeError } {
  try {
    const stripped = transform(request.code, {
      transforms: request.lang === 'ts' ? ['typescript'] : [],
      disableESTransforms: true,
    }).code
    return { code: request.lang === 'ts' ? stripped : request.code }
  } catch (thrown) {
    return { error: syntaxError(thrown) }
  }
}

/** Evaluates `wrapped` (whose first line is the wrapper's) as the solution file. */
function evaluateWrapped(wrapped: string): { value: unknown } | { error: CodeError } {
  try {
    return { value: evaluate(`${wrapped}\n//# sourceURL=${SOURCE_NAME}`) }
  } catch (thrown) {
    return { error: syntaxError(thrown) }
  }
}

/** The code as a factory of the entry function, evaluated again each time it is called. */
function compile(request: WorkerRunRequest): { value: Factory } | { error: CodeError } {
  const prepared = prepare(request)
  if ('error' in prepared) return { error: prepared.error }
  const entry = request.entry
  const evaluated = evaluateWrapped(
    `(function () {\n${prepared.code}\n;return typeof ${entry} === 'function' ? ${entry} : undefined\n})`,
  )
  return 'error' in evaluated ? evaluated : { value: evaluated.value as Factory }
}

function captureConsole(output: OutputBuffer): void {
  const format = (value: unknown) =>
    typeof value === 'string'
      ? value
      : formatValue(encodeJs(value, { maxNodes: 2000, maxChars: 20_000 }), 5000)
  const target = console as unknown as Record<string, unknown>
  for (const method of ['log', 'info', 'debug', 'warn', 'error', 'trace', 'dir', 'table']) {
    const stream = method === 'warn' || method === 'error' ? 'stderr' : 'stdout'
    target[method] = (...args: unknown[]) => {
      output.write(`${args.map(format).join(' ')}\n`, stream)
    }
  }
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

async function runCases(request: WorkerRunRequest): Promise<void> {
  send({ kind: 'started' })
  const compiled = compile(request)
  if ('error' in compiled) {
    send({ kind: 'done', outcome: 'syntax-error', error: compiled.error })
    return
  }
  const output = new OutputBuffer()
  captureConsole(output)
  for (const [index, testCase] of request.cases.entries()) {
    output.startCase()
    const args = clone(testCase.args)
    const started = now()
    let result: WireCase
    try {
      const entry = compiled.value()
      if (typeof entry !== 'function') {
        if (index === 0) {
          send({ kind: 'done', outcome: 'entry-not-found' })
          return
        }
        throw new TypeError(`${request.entry} is not a function`)
      }
      let value: unknown = (entry as (...args: unknown[]) => unknown)(...args)
      if (isThenable(value)) value = await value
      const durationMs = now() - started
      result = { id: testCase.id, value: encodeJs(value), ...output.take(), durationMs }
    } catch (thrown) {
      const durationMs = now() - started
      result = { id: testCase.id, error: codeError(thrown), ...output.take(), durationMs }
    }
    send({ kind: 'case', result })
  }
  send({ kind: 'done', outcome: 'completed' })
}

async function runScript(request: WorkerScriptRequest): Promise<void> {
  send({ kind: 'started' })
  const prepared = prepare(request)
  const compiled =
    'error' in prepared
      ? { error: prepared.error }
      : evaluateWrapped(`(async function () {\n${prepared.code}\n})`)
  if ('error' in compiled) {
    send({ kind: 'done', outcome: 'syntax-error', error: compiled.error })
    return
  }
  const output = new OutputBuffer(RUN_LIMITS.maxOutputPerRun, RUN_LIMITS.maxOutputPerRun)
  captureConsole(output)
  const started = now()
  let error: CodeError | undefined
  try {
    // Output printed after the script's own end (a timer it left behind) is not captured.
    await (compiled.value as () => Promise<unknown>)()
  } catch (thrown) {
    error = codeError(thrown)
  }
  const result: WireScript = { ...output.takeChunks(), durationMs: now() - started }
  if (error !== undefined) result.error = error
  send({ kind: 'script-result', result })
  send({ kind: 'done', outcome: 'completed' })
}

swallowStrayErrors()
globalThis.onmessage = (event: MessageEvent) => {
  globalThis.onmessage = null
  const request = parseWorkerRequest(event.data)
  if (request?.kind !== 'run' && request?.kind !== 'run-script') {
    send({ kind: 'done', outcome: 'crashed', error: { name: 'Error', message: 'bad request' } })
    return
  }
  const running = request.kind === 'run' ? runCases(request) : runScript(request)
  running.catch((error: unknown) => {
    send({
      kind: 'done',
      outcome: 'crashed',
      error: { name: 'Error', message: clip(errorMessage(error), RUN_LIMITS.maxMessage) },
    })
  })
}
send({ kind: 'ready' })
