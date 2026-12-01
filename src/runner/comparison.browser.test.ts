import { afterAll, describe, expect, it } from 'vitest'
import { createRunner, type JsonValue, type RunLang } from '@/runner'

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

const js = (expression: string) => `function solve() {\n  return ${expression}\n}\n`
const py = (expression: string) => `def solve():\n    return ${expression}\n`

describe('comparison rules (Q6)', { timeout: 120_000 }, () => {
  it.each([
    [
      'object key order is irrelevant',
      js('{ b: 1, a: [2, { d: 4, c: 3 }] }'),
      { a: [2, { c: 3, d: 4 }], b: 1 },
      'passed',
    ],
    ['array order matters', js('[1, 2]'), [2, 1], 'failed'],
    ['-0 equals 0', js('-0'), 0, 'passed'],
    ['floats compare exactly', js('0.1 + 0.2'), 0.3, 'failed'],
    ['null', js('null'), null, 'passed'],
    ['a boolean is not a number', js('true'), 1, 'failed'],
    ['strings', js('"é\\u0000"'), 'é\u0000', 'passed'],
  ] as const)('JavaScript: %s', async (_name, code, expected, status) => {
    expect((await returnOf('js', code, expected as JsonValue)).status).toBe(status)
  })

  it.each([
    [
      'dict key order is irrelevant',
      py('{"b": 1, "a": [2, {"d": 4, "c": 3}]}'),
      { a: [2, { c: 3, d: 4 }], b: 1 },
      'passed',
    ],
    ['list order matters', py('[1, 2]'), [2, 1], 'failed'],
    ['a tuple is an array', py('(1, (2, 3))'), [1, [2, 3]], 'passed'],
    ['-0.0 equals 0', py('-0.0'), 0, 'passed'],
    ['an integral float equals the integer', py('2.0'), 2, 'passed'],
    ['floats compare exactly', py('0.1 + 0.2'), 0.3, 'failed'],
    ['None is null', py('None'), null, 'passed'],
    ['True is not 1', py('True'), 1, 'failed'],
    [
      'keys become strings, as json.dumps does',
      py('{1: "a", 2.5: "b", None: "c", False: "d"}'),
      { 1: 'a', 2.5: 'b', null: 'c', false: 'd' },
      'passed',
    ],
    ['2**64 equals the same integer', py('2 ** 64'), 2 ** 64, 'passed'],
  ] as const)('Python: %s', async (_name, code, expected, status) => {
    expect((await returnOf('py', code, expected as JsonValue)).status).toBe(status)
  })

  it.each([
    ['js', js('NaN'), 'NaN'],
    ['js', js('[Infinity, -Infinity]'), '[Infinity, -Infinity]'],
    ['js', js('2n ** 64n + 1n'), '18446744073709551617'],
    ['js', js('undefined'), '<undefined>'],
    ['js', js('new Set([1, 2])'), '<Set(2)>'],
    ['js', js('{ a: undefined }'), '{"a": <undefined>}'],
    ['py', py('float("nan")'), 'NaN'],
    ['py', py('[float("inf"), float("-inf")]'), '[Infinity, -Infinity]'],
    ['py', py('2 ** 64 + 1'), '18446744073709551617'],
    ['py', py('{1, 2}'), '<set {1, 2}>'],
    ['py', py('{(1, 2): "a"}'), '<dict with a tuple key>'],
    ['py', py('{1: "a", "1": "b"}'), '<dict whose keys repeat as JSON: 1>'],
  ] as const)('%s: %s is not JSON and is described as %s', async (lang, code, text) => {
    const result = await returnOf(lang, code, null)
    expect(result.status).toBe('failed')
    expect(result.returned).toEqual({ kind: 'description', text })
  })

  it('a big integer never equals a rounded expected number', async () => {
    // tests.json numbers are doubles: 2**64 + 1 is read as 2**64.
    const result = await returnOf('py', py('2 ** 64 + 1'), 2 ** 64 + 1)
    expect(result.status).toBe('failed')
  })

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
