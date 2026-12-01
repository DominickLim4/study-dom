import { afterAll, describe, expect, it } from 'vitest'
import { createRunner, type CaseResult, type JsonValue, type RunLang } from '@/runner'

// Q6: what a solution returns is compared with the expected value by the rules in value.ts. These
// tests go through the real sandbox in each language, so Python's and JavaScript's own values
// (tuples, sets, big integers, NaN, -0…) are checked as they actually arrive.

const runner = createRunner()
afterAll(() => {
  runner.dispose()
})

/** Runs `body` (the code of `solve`) for one case and returns that case. */
async function returnOf(lang: RunLang, code: string, expected: JsonValue, args: JsonValue[] = []) {
  const result = await runner.run({
    lang,
    code,
    entry: 'solve',
    cases: [{ id: 'only', args, expected }],
    timeoutMs: 10_000,
  })
  expect(result.outcome).toBe('completed')
  const only = result.cases[0]
  if (only === undefined) throw new Error('the case is missing')
  return only
}

/**
 * One run per table: the solution returns the value named by its argument. Cases are independent
 * (fresh arguments, the module evaluated again for each), so batching them only saves starting a
 * runtime per scenario, which costs seconds for Python on a slow machine.
 */
type Row = readonly [name: string, expression: string, expected: unknown, ...rest: unknown[]]

function batch(lang: 'js' | 'py', rows: readonly Row[]) {
  const code =
    lang === 'js'
      ? `const VALUES = {\n${rows.map(([name, expression]) => `  ${JSON.stringify(name)}: () => (${expression}),`).join('\n')}\n}\nfunction solve(name) {\n  return VALUES[name]()\n}\n`
      : `VALUES = {\n${rows.map(([name, expression]) => `    ${JSON.stringify(name)}: lambda: ${expression},`).join('\n')}\n}\ndef solve(name):\n    return VALUES[name]()\n`
  let pending: Promise<Map<string, CaseResult>> | null = null
  return (name: string): Promise<CaseResult> => {
    pending ??= runner
      .run({
        lang,
        code,
        entry: 'solve',
        cases: rows.map(([caseName, , expected]) => ({
          id: caseName,
          args: [caseName],
          expected: expected as JsonValue,
        })),
        timeoutMs: 20_000,
      })
      .then((result) => {
        expect(result.outcome).toBe('completed')
        return new Map(result.cases.map((testCase) => [testCase.id, testCase]))
      })
    return pending.then((cases) => {
      const found = cases.get(name)
      if (found === undefined) throw new Error(`no result for ${name}`)
      return found
    })
  }
}

const JS_RULES = [
  [
    'object key order is irrelevant',
    '{ b: 1, a: [2, { d: 4, c: 3 }] }',
    { a: [2, { c: 3, d: 4 }], b: 1 },
    'passed',
  ],
  ['array order matters', '[1, 2]', [2, 1], 'failed'],
  ['-0 equals 0', '-0', 0, 'passed'],
  ['floats compare exactly', '0.1 + 0.2', 0.3, 'failed'],
  ['null', 'null', null, 'passed'],
  ['a boolean is not a number', 'true', 1, 'failed'],
  ['strings', '"é\\u0000"', 'é\u0000', 'passed'],
] as const

const PY_RULES = [
  [
    'dict key order is irrelevant',
    '{"b": 1, "a": [2, {"d": 4, "c": 3}]}',
    { a: [2, { c: 3, d: 4 }], b: 1 },
    'passed',
  ],
  ['list order matters', '[1, 2]', [2, 1], 'failed'],
  ['a tuple is an array', '(1, (2, 3))', [1, [2, 3]], 'passed'],
  ['-0.0 equals 0', '-0.0', 0, 'passed'],
  ['an integral float equals the integer', '2.0', 2, 'passed'],
  ['floats compare exactly', '0.1 + 0.2', 0.3, 'failed'],
  ['None is null', 'None', null, 'passed'],
  ['True is not 1', 'True', 1, 'failed'],
  [
    'keys become strings, as json.dumps does',
    '{1: "a", 2.5: "b", None: "c", False: "d"}',
    { 1: 'a', 2.5: 'b', null: 'c', false: 'd' },
    'passed',
  ],
  ['2**64 equals the same integer', '2 ** 64', 2 ** 64, 'passed'],
  // tests.json numbers are doubles: 2**64 + 1 is read as 2**64.
  ['a big integer never equals a rounded expected number', '2 ** 64 + 1', 2 ** 64 + 1, 'failed'],
] as const

const JS_DESCRIBED = [
  ['NaN', 'NaN', 'NaN'],
  ['infinities', '[Infinity, -Infinity]', '[Infinity, -Infinity]'],
  ['a BigInt', '2n ** 64n + 1n', '18446744073709551617'],
  ['undefined', 'undefined', '<undefined>'],
  ['a Set', 'new Set([1, 2])', '<Set(2)>'],
  ['an undefined property', '{ a: undefined }', '{"a": <undefined>}'],
] as const

const PY_DESCRIBED = [
  ['NaN', 'float("nan")', 'NaN'],
  ['infinities', '[float("inf"), float("-inf")]', '[Infinity, -Infinity]'],
  ['a big integer', '2 ** 64 + 1', '18446744073709551617'],
  ['a set', '{1, 2}', '<set {1, 2}>'],
  ['a tuple key', '{(1, 2): "a"}', '<dict with a tuple key>'],
  ['keys that repeat as JSON', '{1: "a", "1": "b"}', '<dict whose keys repeat as JSON: 1>'],
] as const

describe('comparison rules (Q6)', { timeout: 120_000 }, () => {
  const jsRules = batch('js', JS_RULES)
  const pyRules = batch('py', PY_RULES)
  const jsDescribed = batch(
    'js',
    JS_DESCRIBED.map(([name, expression]) => [name, expression, null] as const),
  )
  const pyDescribed = batch(
    'py',
    PY_DESCRIBED.map(([name, expression]) => [name, expression, null] as const),
  )

  it.each(JS_RULES)('JavaScript: %s', async (name, _expression, _expected, status) => {
    expect((await jsRules(name)).status).toBe(status)
  })

  it.each(PY_RULES)('Python: %s', async (name, _expression, _expected, status) => {
    expect((await pyRules(name)).status).toBe(status)
  })

  it.each(JS_DESCRIBED)(
    'JavaScript: %s is not JSON and is described',
    async (name, _expression, text) => {
      const result = await jsDescribed(name)
      expect(result.status).toBe('failed')
      expect(result.returned).toEqual({ kind: 'description', text })
    },
  )

  it.each(PY_DESCRIBED)(
    'Python: %s is not JSON and is described',
    async (name, _expression, text) => {
      const result = await pyDescribed(name)
      expect(result.status).toBe('failed')
      expect(result.returned).toEqual({ kind: 'description', text })
    },
  )

  it.each(['js', 'py'] as const)('%s: every case gets fresh arguments', async (lang) => {
    const shared: JsonValue[] = [[3, 1, 2]]
    const code =
      lang === 'js'
        ? 'function solve(list) {\n  list.sort()\n  list.push(99)\n  return list\n}\n'
        : 'def solve(items):\n    items.sort()\n    items.append(99)\n    return items\n'
    const result = await runner.run({
      lang,
      code,
      entry: 'solve',
      cases: [
        { id: 'a', args: shared, expected: [1, 2, 3, 99] },
        { id: 'b', args: shared, expected: [1, 2, 3, 99] },
      ],
    })
    expect(result.cases.map((testCase) => testCase.status)).toEqual(['passed', 'passed'])
    expect(shared).toEqual([[3, 1, 2]])
  })

  it.each(['js', 'py'] as const)(
    '%s: state of the module does not carry over between cases',
    async (lang) => {
      const code =
        lang === 'js'
          ? 'let calls = 0\nfunction solve() {\n  calls += 1\n  return calls\n}\n'
          : 'calls = 0\ndef solve():\n    global calls\n    calls += 1\n    return calls\n'
      const result = await runner.run({
        lang,
        code,
        entry: 'solve',
        cases: [
          { id: 'a', args: [], expected: 1 },
          { id: 'b', args: [], expected: 1 },
        ],
      })
      expect(result.passed).toBe(2)
    },
  )
})

describe('languages and errors', { timeout: 120_000 }, () => {
  it.each([
    ['js', 'function solve(a, b) {\n  console.log("sum", a, b, { a })\n  return a + b\n}\n'],
    [
      'ts',
      'function solve(a: number, b: number): number {\n  console.log("sum", a, b, { a })\n  return a + b\n}\n',
    ],
    ['py', 'def solve(a, b):\n    print("sum", a, b, {"a": a})\n    return a + b\n'],
  ] as const)('%s: runs every case, with its output and time', async (lang, code) => {
    const result = await runner.run({
      lang,
      code,
      entry: 'solve',
      cases: [
        { id: 'a', args: [1, 2], expected: 3 },
        { id: 'b', args: [2, 2], expected: 5 },
      ],
    })
    expect(result.outcome).toBe('completed')
    expect(result.cases.map((testCase) => testCase.status)).toEqual(['passed', 'failed'])
    expect(result.cases[1]?.returned).toEqual({ kind: 'json', value: 4 })
    expect(result.cases[0]?.output).toBe(
      lang === 'py' ? "sum 1 2 {'a': 1}\n" : 'sum 1 2 {"a": 1}\n',
    )
    expect(result.cases[0]?.durationMs).toBeGreaterThanOrEqual(0)
    expect([result.passed, result.total]).toEqual([1, 2])
  })

  it.each([
    ['js', 'function solve() {\n  const x = 1\n  return x +\n}\n', 4],
    ['ts', 'function solve(): number {\n  const x: number = 1\n  return x +\n}\n', 4],
    ['py', 'def solve():\n    x = 1\n    return x +\n', 3],
  ] as const)('%s: a syntax error ends the run with its line', async (lang, code, line) => {
    const result = await runner.run({
      lang,
      code,
      entry: 'solve',
      cases: [{ id: 'a', args: [], expected: 1 }],
    })
    expect(result.outcome).toBe('syntax-error')
    expect(result.error).toMatchObject({ name: 'SyntaxError', line })
    expect(result.cases[0]?.status).toBe('not-run')
  })

  it.each([
    ['js', 'function solve() {\n  const items = []\n  return items[0].name\n}\n'],
    [
      'ts',
      'function solve(): string {\n  const items: { name: string }[] = []\n  return items[0]!.name\n}\n',
    ],
    ['py', 'def solve():\n    items = []\n    return items[0]\n'],
  ] as const)('%s: an error in a case has its line', async (lang, code) => {
    const result = await runner.run({
      lang,
      code,
      entry: 'solve',
      cases: [
        { id: 'a', args: [], expected: 1 },
        { id: 'b', args: [], expected: 1 },
      ],
    })
    expect(result.outcome).toBe('completed')
    expect(result.cases.map((testCase) => testCase.status)).toEqual(['error', 'error'])
    expect(result.cases[0]?.error).toMatchObject({
      name: lang === 'py' ? 'IndexError' : 'TypeError',
      line: 3,
    })
  })

  it.each([
    ['js', 'function other() { return 1 }\n'],
    ['py', 'def other():\n    return 1\n'],
  ] as const)('%s: a missing entry function is reported', async (lang, code) => {
    const result = await runner.run({
      lang,
      code,
      entry: 'solve',
      cases: [{ id: 'a', args: [], expected: 1 }],
    })
    expect(result.outcome).toBe('entry-not-found')
  })

  it('awaits an async JavaScript solution', async () => {
    const result = await returnOf(
      'js',
      'async function solve() {\n  await null\n  return 7\n}\n',
      7,
    )
    expect(result.status).toBe('passed')
  })

  it('reports a thrown value that is not an Error', async () => {
    const result = await returnOf('js', 'function solve() {\n  throw { code: 42 }\n}\n', null)
    expect(result.error).toEqual({ name: 'Thrown value', message: '{"code": 42}' })
  })

  it('does not run if __name__ == "__main__" blocks', async () => {
    const code = 'def solve():\n    return 1\nif __name__ == "__main__":\n    print("main")\n'
    const result = await returnOf('py', code, 1)
    expect([result.status, result.output]).toEqual(['passed', ''])
  })
})
