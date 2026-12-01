import { afterAll, describe, expect, it } from 'vitest'
import { createRunner, RUN_LIMITS, type RunLang, type ScriptResult } from '@/runner'

// Script mode: a code block from a note or a lesson, run once, top to bottom, in the same sandbox
// as solutions and under the same limits.

const runner = createRunner()
afterAll(() => {
  runner.dispose()
})

function script(lang: RunLang, code: string, timeoutMs = 10_000, signal?: AbortSignal) {
  return runner.runScript({ lang, code, timeoutMs }, signal === undefined ? {} : { signal })
}

const text = (result: ScriptResult) => result.output.map((chunk) => chunk.text).join('')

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
    return { value: await task(), lagMs }
  } finally {
    clearInterval(timer)
  }
}

const PRINTS: Record<RunLang, string> = {
  js: 'console.log("olá, mundo")\nconsole.error("aviso: ç")\nconsole.log(1, [2, 3], { a: "ü" })\n',
  ts: 'const name: string = "olá, mundo"\nconsole.log(name)\nconsole.error("aviso: ç")\nconsole.log(1, [2, 3], { a: "ü" })\n',
  py: 'import sys\nprint("olá, mundo")\nprint("aviso: ç", file=sys.stderr)\nprint(1, [2, 3], {"a": "ü"})\n',
}

const THIRD_LINE: Record<RunLang, string> = {
  js: '1 [2, 3] {"a": "ü"}\n',
  ts: '1 [2, 3] {"a": "ü"}\n',
  py: "1 [2, 3] {'a': 'ü'}\n",
}

describe.each(['js', 'ts', 'py'] as const)('scripts in %s', (lang) => {
  it('prints several lines, stdout and stderr in order', { timeout: 120_000 }, async () => {
    const result = await script(lang, PRINTS[lang])
    expect(result.outcome).toBe('completed')
    expect(result.output).toEqual([
      { stream: 'stdout', text: 'olá, mundo\n' },
      { stream: 'stderr', text: 'aviso: ç\n' },
      { stream: 'stdout', text: THIRD_LINE[lang] },
    ])
    expect(result.outputTruncated).toBe(false)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
  })

  it(
    'reports an exception with its line, keeping what was printed',
    { timeout: 60_000 },
    async () => {
      const code =
        lang === 'py'
          ? 'print("before")\nitems = []\nitems[0]\n'
          : 'console.log("before")\nconst items: any = []\nitems[0].name\n'.replace(
              ': any',
              lang === 'ts' ? ': any' : '',
            )
      const result = await script(lang, code)
      expect(result.outcome).toBe('error')
      expect(result.error).toMatchObject({
        name: lang === 'py' ? 'IndexError' : 'TypeError',
        line: 3,
      })
      expect(text(result)).toBe('before\n')
    },
  )

  it('reports a syntax error with its line and runs nothing', { timeout: 60_000 }, async () => {
    const code = lang === 'py' ? 'print("x")\nx = (1 +\n' : 'console.log("x")\nconst x = 1 +\n'
    const result = await script(lang, code)
    expect(result.outcome).toBe('syntax-error')
    expect(result.error?.name).toBe('SyntaxError')
    expect(result.error?.line).toBeGreaterThanOrEqual(2)
    expect(result.output).toEqual([])
  })

  it(
    'treats code that only defines things as a run with no output',
    { timeout: 60_000 },
    async () => {
      const code =
        lang === 'py'
          ? 'def double(x):\n    return 2 * x\n'
          : 'function double(x: number) {\n  return 2 * x\n}\n'.replace(
              ': number',
              lang === 'ts' ? ': number' : '',
            )
      const result = await script(lang, code)
      expect(result).toMatchObject({ outcome: 'completed', output: [], outputTruncated: false })
      expect(result.value).toBeUndefined()
      expect(result.error).toBeUndefined()
    },
  )

  it(
    'stops an endless loop at the limit, page responsive, runner usable',
    { timeout: 120_000 },
    async () => {
      await runner.prepare(lang)
      const loop = lang === 'py' ? 'while True:\n    pass\n' : 'for (;;) {}\n'
      const { value: result, lagMs } = await withPageLag(() => script(lang, loop, 700))
      expect(result.outcome).toBe('timeout')
      expect(lagMs).toBeLessThan(250)
      const next = await script(lang, lang === 'py' ? 'print("ok")\n' : 'console.log("ok")\n')
      expect([next.outcome, text(next)]).toEqual(['completed', 'ok\n'])
    },
  )

  it('stops when cancelled', { timeout: 60_000 }, async () => {
    const controller = new AbortController()
    const loop = lang === 'py' ? 'while True:\n    pass\n' : 'for (;;) {}\n'
    const running = script(lang, loop, 30_000, controller.signal)
    setTimeout(() => {
      controller.abort()
    }, 300)
    const started = performance.now()
    const result = await running
    expect(result.outcome).toBe('cancelled')
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('cuts endless output at the cap and marks it', { timeout: 60_000 }, async () => {
    const code =
      lang === 'py'
        ? 'for i in range(100000):\n    print("line", i)\n'
        : 'for (let i = 0; i < 100000; i++) console.log("line " + i)\n'
    const result = await script(lang, code, 30_000)
    expect(result.outcome).toBe('completed')
    expect(result.outputTruncated).toBe(true)
    expect(text(result).length).toBeLessThanOrEqual(RUN_LIMITS.maxOutputPerRun)
    expect(text(result).startsWith('line 0\nline 1\n')).toBe(true)
  })

  it('leaves nothing behind for the next script or case run', { timeout: 120_000 }, async () => {
    const pollute =
      lang === 'py'
        ? 'import builtins, sys\nbuiltins.len = lambda x: -1\nsys.leftover = 1\nleftover = 1\n'
        : 'globalThis.leftover = 1\nArray.prototype.push = function () { return -1 }\nJSON.stringify = () => "patched"\n'
    expect((await script(lang, pollute)).outcome).toBe('completed')
    const check =
      lang === 'py'
        ? 'import sys\nprint(len([1, 2]), hasattr(sys, "leftover"), "leftover" in globals())\n'
        : 'const list = []\nlist.push(1)\nconsole.log(list.length, typeof globalThis.leftover, JSON.stringify([1]))\n'
    const next = await script(lang, check)
    expect(text(next)).toBe(lang === 'py' ? '2 False False\n' : '1 undefined [1]\n')
    expect((await script(lang, pollute)).outcome).toBe('completed')
    const caseRun = await runner.run({
      lang,
      code:
        lang === 'py'
          ? 'import sys\ndef solve():\n    return [len([1, 2]), hasattr(sys, "leftover")]\n'
          : 'function solve() {\n  const list = []\n  list.push(1)\n  return [list.length, typeof globalThis.leftover]\n}\n',
      entry: 'solve',
      cases: [{ id: 'a', args: [], expected: lang === 'py' ? [2, false] : [1, 'undefined'] }],
    })
    expect(caseRun.passed).toBe(1)
  })
})

describe('language specifics', () => {
  it(
    'gives Python the value of a final expression, as its prompt does',
    { timeout: 60_000 },
    async () => {
      const result = await script('py', 'x = 20\nx * 2 + 2\n')
      expect(result.value).toEqual({ kind: 'json', value: 42 })
      expect(result.output).toEqual([])
      const none = await script('py', 'print("shown")\n')
      expect(none.value).toBeUndefined()
      const set = await script('py', '{1, 2}\n')
      expect(set.value).toEqual({ kind: 'description', text: '<set {1, 2}>' })
    },
  )

  it('gives JavaScript no value: only what was printed', { timeout: 60_000 }, async () => {
    const result = await script('js', 'const x = 20\nx * 2 + 2\n')
    expect(result).toMatchObject({ outcome: 'completed', output: [] })
    expect(result.value).toBeUndefined()
  })

  it.each(['js', 'ts'] as const)(
    '%s: supports top-level await',
    { timeout: 60_000 },
    async (lang) => {
      const code =
        'const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))\nawait wait(20)\nconsole.log("after")\n'.replace(
          ': number',
          lang === 'ts' ? ': number' : '',
        )
      const result = await script(lang, code)
      expect([result.outcome, text(result)]).toEqual(['completed', 'after\n'])
    },
  )

  it('reports an error thrown after an await with its line', { timeout: 60_000 }, async () => {
    const result = await script(
      'js',
      'await null\nconsole.log("a")\nthrow new RangeError("late")\n',
    )
    expect(result.outcome).toBe('error')
    expect(result.error).toMatchObject({ name: 'RangeError', message: 'late', line: 3 })
  })

  it('makes input() fail cleanly in Python', { timeout: 60_000 }, async () => {
    const result = await script('py', 'name = input()\n')
    expect(result.outcome).toBe('error')
    expect(result.error?.name).toBe('EOFError')
  })

  it(
    'runs Python if __name__ == "__main__" blocks: a script is the main module',
    { timeout: 60_000 },
    async () => {
      const result = await script('py', 'if __name__ == "__main__":\n    print("main")\n')
      expect(text(result)).toBe('main\n')
    },
  )
})
