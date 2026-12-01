import {
  TESTS_LIMITS,
  isJsonValue,
  parseTests,
  type JsonValue,
  type ProblemTests,
  type TestCase,
} from '@/vault'

// A test case as the person types it: a name, the arguments as one JSON list and the expected
// value as JSON. Each field is checked as it is typed, with a message that says what to change.

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string }

export const caseMessages = {
  empty: 'Escreva um valor JSON, como 42, "texto", [1, 2] ou null.',
  emptyArgs: 'Escreva a lista de argumentos, como [[2, 7, 11, 15], 9]. Sem argumentos: [].',
  quotes: 'Textos em JSON usam aspas duplas: "texto".',
  python: 'Em JSON escreve-se true, false e null (não True, False ou None).',
  trailingComma: 'Há uma vírgula sobrando antes de ] ou }.',
  invalid: 'Não é JSON válido. Confira aspas, vírgulas e colchetes.',
  notList: 'Os argumentos são uma lista: [arg1, arg2]. Um argumento que é lista fica [[1, 2]].',
  tooMany: `No máximo ${String(TESTS_LIMITS.maxArgs)} argumentos.`,
  tooDeep: `Aninhado demais (mais de ${String(TESTS_LIMITS.maxDepth)} níveis).`,
  notFinite: 'Há um número fora do alcance do JSON (como 1e999).',
  nameTooLong: `Nome com mais de ${String(TESTS_LIMITS.maxNameLength)} caracteres.`,
} as const

/** Why `text` is not JSON, in words a person can act on. */
function jsonProblem(text: string): string {
  if (/(^|[\s[{:,])'/u.test(text)) return caseMessages.quotes
  if (/\b(True|False|None)\b/u.test(text)) return caseMessages.python
  if (/,\s*[\]}]/u.test(text)) return caseMessages.trailingComma
  return caseMessages.invalid
}

function parseJson(text: string, empty: string): Checked<unknown> {
  const trimmed = text.trim()
  if (trimmed === '') return { ok: false, message: empty }
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown }
  } catch {
    return { ok: false, message: jsonProblem(trimmed) }
  }
}

/** What JSON.parse can give that tests.json cannot hold: 1e999 is Infinity, nesting is bounded. */
function storable(value: unknown, depth: number): Checked<JsonValue> {
  if (isJsonValue(value, depth)) return { ok: true, value: value as JsonValue }
  const tooDeep = isJsonValue(value, Number.MAX_SAFE_INTEGER)
  return { ok: false, message: tooDeep ? caseMessages.tooDeep : caseMessages.notFinite }
}

/** The expected value: any JSON value. */
export function checkExpected(text: string): Checked<JsonValue> {
  const parsed = parseJson(text, caseMessages.empty)
  if (!parsed.ok) return parsed
  return storable(parsed.value, TESTS_LIMITS.maxDepth)
}

/** The arguments: one JSON list, each item an argument of the function. */
export function checkArgs(text: string): Checked<JsonValue[]> {
  const parsed = parseJson(text, caseMessages.emptyArgs)
  if (!parsed.ok) return parsed
  if (!Array.isArray(parsed.value)) return { ok: false, message: caseMessages.notList }
  const items = parsed.value as unknown[]
  if (items.length > TESTS_LIMITS.maxArgs) return { ok: false, message: caseMessages.tooMany }
  const values: JsonValue[] = []
  for (const item of items) {
    // Each argument may nest one level less than a whole value: the list itself is a level.
    const checked = storable(item, TESTS_LIMITS.maxDepth - 1)
    if (!checked.ok) return checked
    values.push(checked.value)
  }
  return { ok: true, value: values }
}

export function checkName(text: string): Checked<string> {
  const name = text.trim()
  if (name.length > TESTS_LIMITS.maxNameLength)
    return { ok: false, message: caseMessages.nameTooLong }
  return { ok: true, value: name }
}

/** A value as one line of JSON, for showing and for starting an edit. */
export function jsonText(value: JsonValue): string {
  return JSON.stringify(value)
}

/** The arguments of a case as the person types them: one JSON list. */
export function argsText(args: readonly JsonValue[]): string {
  return JSON.stringify(args)
}

/** An id no case of `cases` has: 'c1', 'c2'… */
export function newCaseId(cases: readonly TestCase[]): string {
  const taken = new Set(cases.map((testCase) => testCase.id))
  for (let n = cases.length + 1; ; n++) {
    const id = `c${String(n)}`
    if (!taken.has(id)) return id
  }
}

/** What the person sets of a case; the id is the app's. */
export interface CaseFields {
  name?: string
  args: JsonValue[]
  expected: JsonValue
}

export interface CaseDraft {
  name: string
  args: string
  expected: string
}

export interface CaseCheck {
  name: Checked<string>
  args: Checked<JsonValue[]>
  expected: Checked<JsonValue>
  /** The case to save, when every field is valid. */
  testCase: CaseFields | null
}

export function checkCase(draft: CaseDraft): CaseCheck {
  const name = checkName(draft.name)
  const args = checkArgs(draft.args)
  const expected = checkExpected(draft.expected)
  const testCase =
    name.ok && args.ok && expected.ok
      ? {
          ...(name.value === '' ? {} : { name: name.value }),
          args: args.value,
          expected: expected.value,
        }
      : null
  return { name, args, expected, testCase }
}

export function draftOf(testCase: TestCase): CaseDraft {
  return {
    name: testCase.name ?? '',
    args: argsText(testCase.args),
    expected: jsonText(testCase.expected),
  }
}

/**
 * `tests` with the case `id` replaced by `next` (or added at the end when `id` is null). Fields
 * of the case this app does not know are kept.
 */
export function putCase(tests: ProblemTests, id: string | null, next: CaseFields): ProblemTests {
  if (id === null) {
    return { ...tests, cases: [...tests.cases, { id: newCaseId(tests.cases), ...next }] }
  }
  return {
    ...tests,
    cases: tests.cases.map((testCase) => {
      if (testCase.id !== id) return testCase
      const kept: TestCase = { ...testCase, args: next.args, expected: next.expected, id }
      if (next.name === undefined) delete kept.name
      else kept.name = next.name
      return kept
    }),
  }
}

export function removeCase(tests: ProblemTests, id: string): ProblemTests {
  return { ...tests, cases: tests.cases.filter((testCase) => testCase.id !== id) }
}

/** What is wrong with a tests.json, said for the person; `detail` is the checker's own words. */
export interface TestsTextProblem {
  message: string
  detail?: string
}

export type TestsText =
  { ok: true; tests: ProblemTests } | { ok: false; problems: TestsTextProblem[] }

/** Reads tests.json text as the cases panel needs it: the tests, or what is wrong with them. */
export function readTestsText(text: string): TestsText {
  if (new TextEncoder().encode(text).length > TESTS_LIMITS.maxBytes) {
    return { ok: false, problems: [{ message: testsMessages.size }] }
  }
  let value: unknown
  try {
    value = JSON.parse(text.startsWith('\uFEFF') ? text.slice(1) : text) as unknown
  } catch (error) {
    return {
      ok: false,
      problems: [
        { message: testsMessages.json, detail: error instanceof Error ? error.message : '' },
      ],
    }
  }
  const parsed = parseTests(value)
  if (parsed.ok) return { ok: true, tests: parsed.tests }
  return {
    ok: false,
    problems: parsed.problems.map((problem) =>
      problem.code === 'version'
        ? { message: testsMessages.version }
        : { message: testsMessages.shape(problem.where), detail: problem.message },
    ),
  }
}

export const testsMessages = {
  size: 'O arquivo é grande demais (mais de 1 MiB).',
  json: 'O arquivo não é JSON válido.',
  version: 'O arquivo foi escrito por uma versão mais nova do app.',
  shape: (where: string) =>
    where === ''
      ? 'O arquivo não está no formato dos casos.'
      : `O campo ${where} não está no formato dos casos.`,
}
