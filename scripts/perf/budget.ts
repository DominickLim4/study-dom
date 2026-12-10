// The size budget (npm run perf:budget, after scripts/perf/bundle.ts): compares the measures of
// test-results/perf/bundle.json with the limits in scripts/perf/budget.json, prints one line per
// measure (value, limit, room left) and exits with 1 when a measure is over its limit.
// Limits are gzip bytes; raise one only on purpose, in the same change that makes the app bigger.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkBudget, measuresOf, type Budget, type MeasuredFile } from './budget-check.ts'

const read = (relative: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'))

const bundle = read('../../test-results/perf/bundle.json') as { files: MeasuredFile[] }
const budget = read('./budget.json') as Budget

const measured = measuresOf(bundle.files)
const overruns = checkBudget(measured, budget)
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`

console.log('Size budget (gzip)')
for (const [measure, { max }] of Object.entries(budget)) {
  const value = measured[measure] ?? 0
  const room = max - value
  const verdict = room < 0 ? `OVER by ${kb(-room)}` : `${kb(room)} left`
  console.log(`  ${measure}: ${kb(value)} of ${kb(max)}, ${verdict}`)
}
if (overruns.length > 0) {
  for (const { measure, value, max } of overruns) {
    console.error(
      `\n${measure} is over budget: ${kb(value)} (${String(value)} bytes), limit ${kb(max)} (${String(max)} bytes), ${kb(value - max)} over.`,
    )
  }
  console.error(
    'Shrink what grew or, if the growth is intended, raise the limit in scripts/perf/budget.json.',
  )
  process.exitCode = 1
}
