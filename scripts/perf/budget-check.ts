// The size budget of the build, as pure functions: what to measure in test-results/perf/bundle.json
// and how the measures compare with scripts/perf/budget.json, and which source files must stay out
// of the first load. Run by scripts/perf/budget.ts.

/** Limit of each measure, in gzip bytes. */
export type Budget = Record<string, { max: number }>

/** scripts/perf/budget.json: the limits, and the source files the first load must not carry. */
export interface BudgetFile {
  limits: Budget
  /**
   * Paths from the root ('src/features/readings/route.tsx'), or folders ending in '/'
   * ('node_modules/yaml/'): code that only loads on demand.
   */
  forbiddenInitial: string[]
}

const FORBIDDEN_KEY = 'forbiddenInitial'

/** Reads budget.json: every key is a measure's limit, except `forbiddenInitial`, a list of paths. */
export function parseBudget(raw: Record<string, unknown>): BudgetFile {
  const limits: Budget = {}
  let forbiddenInitial: string[] = []
  for (const [key, value] of Object.entries(raw)) {
    if (key === FORBIDDEN_KEY) {
      if (!Array.isArray(value) || !value.every((path) => typeof path === 'string')) {
        throw new Error(`${FORBIDDEN_KEY} must be a list of paths`)
      }
      forbiddenInitial = value
      continue
    }
    const max = (value as { max?: unknown } | null)?.max
    if (typeof max !== 'number') throw new Error(`the limit of ${key} must be { "max": <bytes> }`)
    limits[key] = { max }
  }
  return { limits, forbiddenInitial }
}

/** A chunk of the build as bundle.json lists it: its source modules, paths from the root. */
export interface BuiltChunk {
  file: string
  /** Part of the first load (the entry and its static imports). */
  initial: boolean
  modules: string[]
}

export interface ForbiddenHit {
  module: string
  chunk: string
}

/** A forbidden path ending in '/' names every file under that folder (a library), else one file. */
const matcherOf =
  (forbidden: string) =>
  (module: string): boolean =>
    forbidden.endsWith('/') ? module.startsWith(forbidden) : module === forbidden

/**
 * The forbidden files the first load carries, each with a chunk that carries it (for a folder, the
 * first file under it that the first load carries). A forbidden file or folder that no chunk holds
 * is an error: a renamed or deleted file must not pass as "kept out".
 */
export function checkForbidden(
  chunks: readonly BuiltChunk[],
  forbidden: readonly string[],
): ForbiddenHit[] {
  const built = chunks.flatMap((chunk) => chunk.modules)
  const missing = forbidden.filter((path) => !built.some(matcherOf(path)))
  if (missing.length > 0) {
    throw new Error(`${FORBIDDEN_KEY} names files the build does not have: ${missing.join(', ')}`)
  }
  return forbidden.flatMap((path) => {
    const matches = matcherOf(path)
    for (const chunk of chunks) {
      const module = chunk.initial ? chunk.modules.find(matches) : undefined
      if (module !== undefined) return [{ module, chunk: chunk.file }]
    }
    return []
  })
}

export interface Overrun {
  measure: string
  value: number
  max: number
}

/** The fields of a file in bundle.json that the budget reads. */
export interface MeasuredFile {
  path: string
  load: string
  kind: 'js' | 'css' | 'font' | 'wasm' | 'other'
  gzip: number
}

/** The index worker: its own file, built from src/app/workers/index.worker.ts. */
const indexWorker = /^assets\/index\.worker-[^/]+\.js$/u

/**
 * The measures the budget can name, in gzip bytes: the JavaScript and the CSS of the first load,
 * the index worker and everything the service worker caches in the background (group "shell").
 * A measure the build does not have (no index worker found) is left out, not set to zero.
 */
export function measuresOf(files: readonly MeasuredFile[]): Record<string, number> {
  const total = (keep: (file: MeasuredFile) => boolean) =>
    files.filter(keep).reduce((sum, file) => sum + file.gzip, 0)
  const measures: Record<string, number> = {
    'initial-js': total((file) => file.load === 'initial' && file.kind === 'js'),
    'initial-css': total((file) => file.load === 'initial' && file.kind === 'css'),
    'shell-total': total((file) => file.load === 'shell'),
  }
  const workers = files.filter((file) => indexWorker.test(file.path))
  if (workers.length > 0) measures['index-worker'] = total((file) => indexWorker.test(file.path))
  return measures
}

/**
 * The measures above their limit. A measure the budget names and the measurement lacks is an
 * error: a renamed file or a broken measurement must not pass as "within budget".
 */
export function checkBudget(measured: Record<string, number>, budget: Budget): Overrun[] {
  const missing = Object.keys(budget).filter((measure) => !(measure in measured))
  if (missing.length > 0) {
    throw new Error(`budget names measures the build does not have: ${missing.join(', ')}`)
  }
  return Object.entries(budget)
    .map(([measure, { max }]) => ({ measure, value: measured[measure] ?? 0, max }))
    .filter((item) => item.value > item.max)
}
