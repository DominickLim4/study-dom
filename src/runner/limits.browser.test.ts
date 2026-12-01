import { afterAll, describe, expect, it } from 'vitest'
import { createRunner, RUN_LIMITS, type RunLang, type RunResult } from '@/runner'

// Q2: a solution that loops, recurses without end, prints without end or allocates too much
// never freezes the app's page, and the runner serves the next run normally.

const runner = createRunner()
afterAll(() => {
  runner.dispose()
})

function solve(lang: RunLang, code: string, timeoutMs = 1000, signal?: AbortSignal) {
  return runner.run(
    { lang, code, entry: 'solve', cases: [{ id: 'one', args: [], expected: 1 }], timeoutMs },
    signal === undefined ? {} : { signal },
  )
}

const ONE: Record<RunLang, string> = {
  js: 'function solve() { return 1 }',
  ts: 'function solve(): number { return 1 }',
  py: 'def solve():\n    return 1\n',
}

/** The runner still works: a trivial solution passes. */
async function expectUsable(lang: RunLang) {
  const result = await solve(lang, ONE[lang])
  expect(result.outcome).toBe('completed')
  expect(result.passed).toBe(1)
}

/** Runs `task` while measuring the longest gap between the page's timer ticks. */
async function withPageLag<T>(task: () => Promise<T>): Promise<{ value: T; lagMs: number }> {
  let lagMs = 0
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    lagMs = Math.max(lagMs, now - last)
    last = now
  }, 10)
  try {
    const value = await task()
    return { value, lagMs }
  } finally {
    clearInterval(timer)
  }
}

describe.each(['js', 'py'] as const)('limits in %s', (lang) => {
  const loop =
    lang === 'js'
      ? 'function solve() { for (;;) {} }'
      : 'def solve():\n    while True:\n        pass\n'

  it(
    'stops an infinite loop at the time limit and keeps the page responsive',
    { timeout: 120_000 },
    async () => {
      await runner.prepare(lang)
      const started = performance.now()
      const { value: result, lagMs } = await withPageLag(() => solve(lang, loop, 700))
      expect(result.outcome).toBe('timeout')
      expect(result.cases[0]?.status).toBe('not-run')
      expect(performance.now() - started).toBeLessThan(5000)
      expect(lagMs).toBeLessThan(250)
      await expectUsable(lang)
    },
  )

  it('stops a run when it is cancelled', { timeout: 60_000 }, async () => {
    const controller = new AbortController()
    const running = solve(lang, loop, 30_000, controller.signal)
    setTimeout(() => {
      controller.abort()
    }, 300)
    const started = performance.now()
    const result = await running
    expect(result.outcome).toBe('cancelled')
    expect(performance.now() - started).toBeLessThan(2000)
    await expectUsable(lang)
  })

  it('reports unbounded recursion as an error of the case', { timeout: 60_000 }, async () => {
    const code =
      lang === 'js'
        ? 'function solve(n = 0) {\n  return solve(n + 1) + 1\n}'
        : 'def solve(n=0):\n    return solve(n + 1) + 1\n'
    const result = await solve(lang, code, 10_000)
    expect(result.cases[0]?.status).toBe('error')
    if (lang === 'js') {
      expect(result.outcome).toBe('completed')
      // SpiderMonkey calls it InternalError ('too much recursion').
      expect(['RangeError', 'InternalError']).toContain(result.cases[0]?.error?.name)
      // V8 stops at the function's entry (line 1), the others at the call (line 2).
      expect([1, 2]).toContain(result.cases[0]?.error?.line)
    } else if (result.outcome === 'completed') {
      expect(result.cases[0]?.error).toMatchObject({ name: 'RecursionError', line: 2 })
    } else {
      // WebKit: an exception unwinding a few hundred Python frames overflows the worker's stack
      // and Pyodide stops; the run is reported as crashed.
      expect(result.outcome).toBe('crashed')
      expect(result.error?.message).toMatch(/stack/iu)
    }
    await expectUsable(lang)
  })

  it('cuts endless output and keeps the run', { timeout: 60_000 }, async () => {
    const code =
      lang === 'js'
        ? 'function solve() {\n  for (let i = 0; i < 100000; i++) console.log("line " + i)\n  return 1\n}'
        : 'def solve():\n    for i in range(100000):\n        print("line", i)\n    return 1\n'
    const result = await solve(lang, code, 30_000)
    expect(result.outcome).toBe('completed')
    expect(result.cases[0]?.status).toBe('passed')
    expect(result.cases[0]?.outputTruncated).toBe(true)
    expect(result.cases[0]?.output.length).toBeLessThanOrEqual(RUN_LIMITS.maxOutputPerCase)
    expect(result.cases[0]?.output.startsWith('line 0\n')).toBe(true)
  })

  it('cuts a returned value that is too large to describe', { timeout: 60_000 }, async () => {
    const code =
      lang === 'js'
        ? 'function solve() { return new Array(500000).fill(7) }'
        : 'def solve():\n    return [7] * 500000\n'
    const result: RunResult = await solve(lang, code, 30_000)
    expect(result.outcome).toBe('completed')
    expect(result.cases[0]?.status).toBe('failed')
    expect(result.cases[0]?.returned?.kind).toBe('description')
  })

  it('survives an allocation that cannot be made', { timeout: 60_000 }, async () => {
    const code =
      lang === 'js'
        ? 'function solve() { return new ArrayBuffer(2 ** 40).byteLength }'
        : 'def solve():\n    return len([0] * 2 ** 30)\n'
    const result = await solve(lang, code, 30_000)
    expect(result.outcome).toBe('completed')
    expect(result.cases[0]?.status).toBe('error')
    expect(result.cases[0]?.error?.name).toBe(lang === 'js' ? 'RangeError' : 'MemoryError')
    await expectUsable(lang)
  })

  it('starts every run from a clean state', { timeout: 60_000 }, async () => {
    const write =
      lang === 'js'
        ? 'function solve() { globalThis.leftover = 1; return 1 }'
        : 'import sys\ndef solve():\n    sys.leftover = 1\n    return 1\n'
    const read =
      lang === 'js'
        ? 'function solve() { return typeof globalThis.leftover === "undefined" ? 1 : 0 }'
        : 'import sys\ndef solve():\n    return 0 if hasattr(sys, "leftover") else 1\n'
    expect((await solve(lang, write)).passed).toBe(1)
    expect((await solve(lang, read)).passed).toBe(1)
  })
})

describe('the page side', () => {
  it('replaces a sandbox that stops answering', { timeout: 60_000 }, async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const fragile = createRunner({ container, silenceMs: 3000 })
    try {
      const running = fragile.run(
        {
          lang: 'js',
          code: 'function solve() { for (;;) {} }',
          entry: 'solve',
          cases: [{ id: 'one', args: [], expected: 1 }],
          // Far longer than the silence: a dead frame is found by silence, not by the time limit.
          timeoutMs: 60_000,
        },
        {
          // The frame disappears as soon as the solution starts: no answer will ever come.
          onProgress: (event) => {
            if (event.type === 'started') container.replaceChildren()
          },
        },
      )
      const result = await running
      expect(result.outcome).toBe('crashed')
      expect(result.error?.message).toBe('the sandbox stopped answering')
      const next = await fragile.run({
        lang: 'js',
        code: ONE.js,
        entry: 'solve',
        cases: [{ id: 'one', args: [], expected: 1 }],
      })
      expect(next.passed).toBe(1)
      expect(container.querySelectorAll('iframe')).toHaveLength(1)
    } finally {
      fragile.dispose()
      container.remove()
    }
  })
})

describe('a solution that speaks the protocol itself', () => {
  it.each([
    ['junk', 'function solve() {\n  for (;;) postMessage("junk")\n}'],
    [
      'a second start, to push the time limit back',
      'function solve() {\n  postMessage({ kind: "started" })\n  for (;;) {}\n}',
    ],
    [
      'a flood of valid-looking messages',
      'function solve() {\n  for (;;) postMessage({ kind: "started" })\n}',
    ],
  ])('ends its run as crashed when it sends %s', { timeout: 60_000 }, async (_name, code) => {
    const result = await solve('js', code, 10_000)
    expect(result.outcome).toBe('crashed')
    await expectUsable('js')
  })
})

describe('slowness is not death', () => {
  it('keeps a long run alive past the silence limit', { timeout: 60_000 }, async () => {
    const patient = createRunner({ silenceMs: 5000 })
    try {
      const result = await patient.run({
        lang: 'js',
        code: 'function solve() {\n  const end = Date.now() + 12000\n  while (Date.now() < end) {}\n  return 1\n}',
        entry: 'solve',
        cases: [{ id: 'one', args: [], expected: 1 }],
        timeoutMs: 30_000,
      })
      expect(result.outcome).toBe('completed')
    } finally {
      patient.dispose()
    }
  })

  it('keeps loading Python alive past the silence limit', { timeout: 120_000 }, async () => {
    const patient = createRunner({ silenceMs: 5000 })
    try {
      const result = await patient.run({
        lang: 'py',
        code: ONE.py,
        entry: 'solve',
        cases: [{ id: 'one', args: [], expected: 1 }],
      })
      expect(result.outcome).toBe('completed')
    } finally {
      patient.dispose()
    }
  })
})

describe('Python specifics', () => {
  it('does not count loading Python against the time limit', { timeout: 120_000 }, async () => {
    const cold = createRunner()
    try {
      const phases: string[] = []
      const result = await cold.run(
        {
          lang: 'py',
          code: ONE.py,
          entry: 'solve',
          cases: [{ id: 'one', args: [], expected: 1 }],
          timeoutMs: 200,
        },
        {
          onProgress: (event) => {
            if (event.type === 'loading-python') phases.push(event.phase)
          },
        },
      )
      expect(result.outcome).toBe('completed')
      expect(phases).toContain('start')
    } finally {
      cold.dispose()
    }
  })

  it('survives a recursion deeper than the engine allows', { timeout: 120_000 }, async () => {
    const code =
      'import sys\nsys.setrecursionlimit(10 ** 7)\ndef solve(n=0):\n    return solve(n + 1) + 1\n'
    const result = await solve('py', code, 3000)
    // Frames live on the heap: it runs until the limit, or Pyodide stops when the stack overflows.
    expect(['timeout', 'crashed']).toContain(result.outcome)
    await expectUsable('py')
  })

  it('answers input() with end of file', { timeout: 60_000 }, async () => {
    const result = await solve('py', 'def solve():\n    return input()\n')
    expect(result.cases[0]?.error?.name).toBe('EOFError')
  })
})

describe('TypeScript', () => {
  it('runs after a timeout in another language', { timeout: 60_000 }, async () => {
    expect((await solve('js', 'function solve() { for (;;) {} }', 300)).outcome).toBe('timeout')
    await expectUsable('ts')
  })
})
