import { describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'
import { createRunner, type RunLang, type RunProgress, type RunRequest } from '@/runner'

// Measurements, not checks: `VITE_RUNNER_BENCH=1 npx vitest run --project browser
// --browser.name=<engine> src/runner/runner-bench.browser.test.ts`; results are written to
// .vitest/runner-bench-<engine>.json.

const round = (value: number) => Math.round(value * 10) / 10
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return round(sorted[Math.floor(sorted.length / 2)] ?? Number.NaN)
}

const TRIVIAL: Record<RunLang, string> = {
  js: 'function solve(a, b) { return a + b }',
  ts: 'function solve(a: number, b: number): number { return a + b }',
  py: 'def solve(a, b):\n    return a + b\n',
}

// Naive Fibonacci (about 75 000 calls) and sorting 100 000 numbers, the same work in each language.
const HEAVY: Record<RunLang, string> = {
  js: `function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) }
function solve(n) {
  let x = 1
  const items = []
  for (let i = 0; i < 100000; i++) { x = (x * 1103515245 + 12345) % 2147483648; items.push(x) }
  items.sort((a, b) => a - b)
  return fib(n) + (items[0] >= 0 ? 0 : 1)
}`,
  ts: `function fib(n: number): number { return n < 2 ? n : fib(n - 1) + fib(n - 2) }
function solve(n: number): number {
  let x = 1
  const items: number[] = []
  for (let i = 0; i < 100000; i++) { x = (x * 1103515245 + 12345) % 2147483648; items.push(x) }
  items.sort((a, b) => a - b)
  return fib(n) + (items[0]! >= 0 ? 0 : 1)
}`,
  py: `def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)
def solve(n):
    x = 1
    items = []
    for _ in range(100000):
        x = (x * 1103515245 + 12345) % 2147483648
        items.append(x)
    items.sort()
    return fib(n) + (0 if items[0] >= 0 else 1)
`,
}

function request(lang: RunLang, heavy: boolean): RunRequest {
  return heavy
    ? { lang, code: HEAVY[lang], entry: 'solve', cases: [{ id: 'h', args: [24], expected: 46368 }] }
    : { lang, code: TRIVIAL[lang], entry: 'solve', cases: [{ id: 't', args: [1, 2], expected: 3 }] }
}

describe.runIf(import.meta.env['VITE_RUNNER_BENCH'] === '1')('runner benchmark', () => {
  it('measures loading and runs in each language', { timeout: 600_000 }, async () => {
    const results: Record<string, unknown> = { engine: navigator.userAgent }
    for (const lang of ['js', 'ts', 'py'] as const) {
      const runner = createRunner()
      const marks: Record<string, number> = {}
      const started = performance.now()
      const onProgress = (event: RunProgress) => {
        const name = event.type === 'loading-python' ? `python-${event.phase}` : event.type
        marks[name] ??= round(performance.now() - started)
      }
      const first = await runner.run(request(lang, false), { onProgress })
      expect(first.passed).toBe(1)
      const firstMs = round(performance.now() - started)
      // Let the spare worker finish loading, as it would while the person reads the result.
      await new Promise((resolve) => setTimeout(resolve, lang === 'py' ? 6000 : 500))
      const trivial: number[] = []
      const heavyWall: number[] = []
      const heavyCase: number[] = []
      for (let round = 0; round < 5; round += 1) {
        const t0 = performance.now()
        expect((await runner.run(request(lang, false))).passed).toBe(1)
        trivial.push(performance.now() - t0)
        await new Promise((resolve) => setTimeout(resolve, lang === 'py' ? 6000 : 300))
        const t1 = performance.now()
        const heavy = await runner.run(request(lang, true))
        expect(heavy.passed).toBe(1)
        heavyWall.push(performance.now() - t1)
        heavyCase.push(heavy.cases[0]?.durationMs ?? Number.NaN)
        await new Promise((resolve) => setTimeout(resolve, lang === 'py' ? 6000 : 300))
      }
      results[lang] = {
        firstRunMs: firstMs,
        firstRunMarks: marks,
        warmTrivialRunMedianMs: median(trivial),
        heavyRunMedianMs: median(heavyWall),
        heavyCaseMedianMs: median(heavyCase),
      }
      runner.dispose()
    }
    const engine = navigator.userAgent.includes('Firefox')
      ? 'firefox'
      : navigator.userAgent.includes('Chrome')
        ? 'chromium'
        : 'webkit'
    await commands.writeFile(
      `.vitest/runner-bench-${engine}.json`,
      JSON.stringify(results, null, 2),
    )
  })
})
