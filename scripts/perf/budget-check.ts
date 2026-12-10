// The size budget of the build, as pure functions: what to measure in test-results/perf/bundle.json
// and how the measures compare with scripts/perf/budget.json. Run by scripts/perf/budget.ts.

/** Limit of each measure, in gzip bytes. */
export type Budget = Record<string, { max: number }>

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
