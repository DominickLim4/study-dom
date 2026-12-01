import { createRunner, type Runner } from './client'
import type { RunLang, RunOptions, RunRequest, RunResult } from './types'

// The code runner: solutions run in a sandboxed frame (opaque origin, no network) inside workers,
// never on the app's page. One shared runner serves the app; tests create their own.

export { createRunner, framePolicy, FRAME_SANDBOX } from './client'
export type { Runner, RunnerOptions } from './client'
export { RUN_LIMITS } from './protocol'
export { formatValue, matchesExpected, VALUE_LIMITS, type RunValue } from './value'
export type * from './types'

let shared: Runner | null = null

function runner(): Runner {
  shared ??= createRunner()
  return shared
}

export function run(request: RunRequest, options?: RunOptions): Promise<RunResult> {
  return runner().run(request, options)
}

/** Loads a language before its first run, for instance when a Python solution is opened. */
export function prepareRunner(lang: RunLang, options?: Pick<RunOptions, 'onProgress'>) {
  return runner().prepare(lang, options)
}

/** Stops every run and frees the sandbox (Python keeps a loaded worker waiting otherwise). */
export function disposeRunner(): void {
  shared?.dispose()
  shared = null
}
