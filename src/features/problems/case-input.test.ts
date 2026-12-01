import { describe, expect, it } from 'vitest'
import { TESTS_LIMITS, type ProblemTests } from '@/vault'
import {
  caseMessages,
  checkArgs,
  checkCase,
  checkExpected,
  checkName,
  draftOf,
  newCaseId,
  putCase,
  readTestsText,
  removeCase,
  testsMessages,
} from './case-input'

describe('checkExpected', () => {
  it('accepts any JSON value', () => {
    expect(checkExpected(' [0, 1] ')).toEqual({ ok: true, value: [0, 1] })
    expect(checkExpected('null')).toEqual({ ok: true, value: null })
    expect(checkExpected('"a"')).toEqual({ ok: true, value: 'a' })
  })

  it('says what to fix', () => {
    expect(checkExpected('')).toEqual({ ok: false, message: caseMessages.empty })
    expect(checkExpected("'a'")).toEqual({ ok: false, message: caseMessages.quotes })
    expect(checkExpected('[True]')).toEqual({ ok: false, message: caseMessages.python })
    expect(checkExpected('[1, 2,]')).toEqual({ ok: false, message: caseMessages.trailingComma })
    expect(checkExpected('[1 2]')).toEqual({ ok: false, message: caseMessages.invalid })
    expect(checkExpected('1e999')).toEqual({ ok: false, message: caseMessages.notFinite })
    const deep = '['.repeat(TESTS_LIMITS.maxDepth + 1) + ']'.repeat(TESTS_LIMITS.maxDepth + 1)
    expect(checkExpected(deep)).toEqual({ ok: false, message: caseMessages.tooDeep })
  })
})

describe('checkArgs', () => {
  it('takes one JSON list of arguments', () => {
    expect(checkArgs('[[2, 7, 11, 15], 9]')).toEqual({ ok: true, value: [[2, 7, 11, 15], 9] })
    expect(checkArgs('[]')).toEqual({ ok: true, value: [] })
  })

  it('refuses anything that is not a list, or too long', () => {
    expect(checkArgs('')).toEqual({ ok: false, message: caseMessages.emptyArgs })
    expect(checkArgs('9')).toEqual({ ok: false, message: caseMessages.notList })
    expect(checkArgs('{"a": 1}')).toEqual({ ok: false, message: caseMessages.notList })
    const many = JSON.stringify(Array.from({ length: TESTS_LIMITS.maxArgs + 1 }, () => 1))
    expect(checkArgs(many)).toEqual({ ok: false, message: caseMessages.tooMany })
    expect(checkArgs('[1, 1e400]')).toEqual({ ok: false, message: caseMessages.notFinite })
  })
})

describe('cases', () => {
  const tests: ProblemTests = {
    v: 1,
    entry: 'twoSum',
    cases: [{ id: 'c1', name: 'básico', args: [[2, 7], 9], expected: [0, 1], note: 'kept' }],
  }

  it('checks every field and builds the case only when all are valid', () => {
    const valid = checkCase({ name: ' dois ', args: '[[1], 1]', expected: '[0]' })
    expect(valid.testCase).toEqual({ name: 'dois', args: [[1], 1], expected: [0] })
    expect(checkCase({ name: '', args: '[]', expected: '1' }).testCase).toEqual({
      args: [],
      expected: 1,
    })
    expect(checkCase({ name: '', args: '1', expected: '1' }).testCase).toBeNull()
    expect(checkName('x'.repeat(TESTS_LIMITS.maxNameLength + 1)).ok).toBe(false)
  })

  it('edits a case in place, keeping fields it does not know', () => {
    const next = putCase(tests, 'c1', { args: [[3, 3], 6], expected: [0, 1] })
    expect(next.cases).toEqual([{ id: 'c1', args: [[3, 3], 6], expected: [0, 1], note: 'kept' }])
    const [first] = tests.cases
    if (first === undefined) throw new Error('no case')
    expect(draftOf(first)).toEqual({
      name: 'básico',
      args: '[[2,7],9]',
      expected: '[0,1]',
    })
  })

  it('adds with a fresh id and removes', () => {
    const added = putCase(tests, null, { args: [], expected: null })
    expect(added.cases.map((testCase) => testCase.id)).toEqual(['c1', 'c2'])
    expect(newCaseId([{ id: 'c2', args: [], expected: 1 }])).toBe('c3')
    expect(removeCase(added, 'c1').cases.map((testCase) => testCase.id)).toEqual(['c2'])
  })
})

describe('readTestsText', () => {
  it('reads valid tests, with or without a byte order mark', () => {
    const text = '{"v":1,"entry":"f","cases":[]}'
    expect(readTestsText(text)).toEqual({ ok: true, tests: { v: 1, entry: 'f', cases: [] } })
    expect(readTestsText(`\uFEFF${text}`).ok).toBe(true)
  })

  it('says what is wrong in words the person can act on', () => {
    const json = readTestsText('{')
    expect(!json.ok && json.problems[0]?.message).toBe(testsMessages.json)
    const newer = readTestsText('{"v":2}')
    expect(!newer.ok && newer.problems[0]?.message).toBe(testsMessages.version)
    const shape = readTestsText('{"v":1,"entry":"f","cases":[{"id":1}]}')
    expect(!shape.ok && shape.problems[0]?.message).toMatch(/^O campo cases\.0\./u)
    const root = readTestsText('[]')
    expect(!root.ok && root.problems[0]?.message).toBe(testsMessages.shape(''))
    const big = readTestsText(' '.repeat(TESTS_LIMITS.maxBytes + 1))
    expect(!big.ok && big.problems[0]?.message).toBe(testsMessages.size)
  })
})
