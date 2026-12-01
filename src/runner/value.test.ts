import { describe, expect, it } from 'vitest'
import { encodeJs } from './encode-js'
import { parseFrameMessage, parsePageMessage, parseWorkerMessage } from './protocol'
import type { JsonValue } from './types'
import {
  formatValue,
  isRunValue,
  matchesExpected,
  toReturned,
  VALUE_LIMITS,
  type RunValue,
} from './value'

const num = (value: number): RunValue => ({ type: 'number', value })
const str = (value: string): RunValue => ({ type: 'string', value })

describe('matchesExpected', () => {
  it.each<[string, JsonValue, RunValue, boolean]>([
    [
      'keys in another order',
      { a: 1, b: 2 },
      {
        type: 'object',
        entries: [
          ['b', num(2)],
          ['a', num(1)],
        ],
      },
      true,
    ],
    ['a missing key', { a: 1, b: 2 }, { type: 'object', entries: [['a', num(1)]] }, false],
    [
      'an extra key',
      { a: 1 },
      {
        type: 'object',
        entries: [
          ['a', num(1)],
          ['b', num(2)],
        ],
      },
      false,
    ],
    [
      'a repeated key',
      { a: 1, b: 1 },
      {
        type: 'object',
        entries: [
          ['a', num(1)],
          ['a', num(1)],
        ],
      },
      false,
    ],
    ['arrays in order', [1, 2], { type: 'array', items: [num(1), num(2)] }, true],
    ['arrays out of order', [1, 2], { type: 'array', items: [num(2), num(1)] }, false],
    ['arrays of other lengths', [1], { type: 'array', items: [num(1), num(1)] }, false],
    ['-0 and 0', 0, num(-0), true],
    ['NaN', 0, num(Number.NaN), false],
    ['exact floats', 0.3, num(0.1 + 0.2), false],
    [
      'a big integer equal to an integer double',
      2 ** 64,
      { type: 'bigint', digits: '18446744073709551616' },
      true,
    ],
    ['a big integer one off', 2 ** 64, { type: 'bigint', digits: '18446744073709551617' }, false],
    [
      'a big integer against a fraction',
      0.5,
      { type: 'bigint', digits: '9007199254740993' },
      false,
    ],
    ['true against 1', 1, { type: 'bool', value: true }, false],
    ['null', null, { type: 'null' }, true],
    ['null against 0', null, num(0), false],
    ['a description', null, { type: 'other', text: 'undefined' }, false],
    ['a truncated value', [], { type: 'truncated' }, false],
    ['a string against a number', '1', num(1), false],
    [
      'nested',
      { a: [{ b: 'x' }] },
      {
        type: 'object',
        entries: [
          ['a', { type: 'array', items: [{ type: 'object', entries: [['b', str('x')]] }] }],
        ],
      },
      true,
    ],
  ])('%s', (_name, expected, actual, matches) => {
    expect(matchesExpected(expected, actual)).toBe(matches)
  })

  it('compares values deeper than the call stack would allow', () => {
    let expected: JsonValue = 1
    let actual: RunValue = num(1)
    for (let depth = 0; depth < 20_000; depth += 1) {
      expected = [expected]
      actual = { type: 'array', items: [actual] }
    }
    expect(matchesExpected(expected, actual)).toBe(true)
  })
})

describe('toReturned and formatValue', () => {
  it('gives JSON when every part is JSON', () => {
    expect(toReturned(encodeJs({ a: [1, 'x', null, true, -0] }))).toEqual({
      kind: 'json',
      value: { a: [1, 'x', null, true, 0] },
    })
  })

  it('describes the rest', () => {
    expect(toReturned(encodeJs([Number.NaN, -Infinity, 2n ** 70n, undefined]))).toEqual({
      kind: 'description',
      text: '<array with holes or undefined (4)>',
    })
    expect(toReturned(encodeJs({ x: [Number.NaN, Infinity, 2n ** 70n, -0] }))).toEqual({
      kind: 'description',
      text: '{"x": [NaN, Infinity, 1180591620717411303424, -0]}',
    })
  })

  it('cuts long text', () => {
    expect(formatValue(encodeJs('x'.repeat(50)), 10)).toBe(`"xxxxxxxxx…`)
  })
})

describe('encodeJs', () => {
  it('keeps safe BigInts as numbers and others exact', () => {
    expect(encodeJs(5n)).toEqual(num(5))
    expect(encodeJs(-(2n ** 60n))).toEqual({ type: 'bigint', digits: '-1152921504606846976' })
    expect(encodeJs(10n ** 5000n)).toEqual({ type: 'other', text: 'BigInt with 5001 digits' })
  })

  it('describes what JSON has no form for', () => {
    expect(encodeJs(new Map())).toEqual({ type: 'other', text: 'Map(0)' })
    expect(encodeJs(new Date(0))).toEqual({ type: 'other', text: 'Date instance' })
    expect(
      encodeJs(function named() {
        return 1
      }),
    ).toEqual({ type: 'other', text: 'function named' })
    expect(encodeJs([1, undefined, 3])).toEqual({
      type: 'other',
      text: 'array with holes or undefined (3)',
    })
  })

  it('stops at the limits instead of following a cycle or a huge value', () => {
    const cycle: unknown[] = []
    cycle.push(cycle)
    expect(isRunValue(encodeJs(cycle))).toBe(true)
    expect(formatValue(encodeJs(cycle))).toContain('…')
    const big = encodeJs(new Array(VALUE_LIMITS.maxNodes + 10).fill(1))
    expect(big.type === 'array' && big.items.at(-1)).toEqual({ type: 'truncated' })
    expect(encodeJs('x'.repeat(VALUE_LIMITS.maxChars + 1))).toEqual({ type: 'truncated' })
  })
})

describe('isRunValue', () => {
  it.each<[string, unknown]>([
    ['an unknown type', { type: 'date', value: 1 }],
    ['an extra key', { type: 'null', extra: 1 }],
    ['a number as text', { type: 'number', value: '1' }],
    ['digits that are not digits', { type: 'bigint', digits: '12a' }],
    ['a broken entry', { type: 'object', entries: [['a']] }],
    ['a key that is not text', { type: 'object', entries: [[1, { type: 'null' }]] }],
    ['a long description', { type: 'other', text: 'x'.repeat(VALUE_LIMITS.maxText + 1) }],
    ['an array', [{ type: 'null' }]],
  ])('refuses %s', (_name, value) => {
    expect(isRunValue(value)).toBe(false)
  })

  it('refuses values past twice the limits', () => {
    let deep: RunValue = { type: 'null' }
    for (let depth = 0; depth < VALUE_LIMITS.maxDepth + 5; depth += 1) {
      deep = { type: 'array', items: [deep] }
    }
    expect(isRunValue(deep)).toBe(false)
    const wide = {
      type: 'array',
      items: new Array(2 * VALUE_LIMITS.maxNodes).fill({ type: 'null' }),
    }
    expect(isRunValue(wide)).toBe(false)
  })
})

describe('message guards', () => {
  const wireCase = { id: 'a', value: num(1), output: '', outputTruncated: false, durationMs: 1 }

  it('accepts what the protocol defines', () => {
    expect(parseWorkerMessage({ kind: 'case', result: wireCase })).not.toBeNull()
    expect(parseFrameMessage({ kind: 'done', id: 3, outcome: 'timeout' })).not.toBeNull()
    expect(
      parsePageMessage({
        kind: 'run',
        id: 1,
        timeoutMs: 100,
        lang: 'py',
        code: '',
        entry: 'f',
        cases: [],
      }),
    ).not.toBeNull()
  })

  it.each<[string, unknown]>([
    ['an extra key', { kind: 'started', id: 1, html: '<b>' }],
    ['an unknown outcome', { kind: 'done', id: 1, outcome: 'passed' }],
    [
      'a case with both value and error',
      { kind: 'case', id: 1, result: { ...wireCase, error: { name: 'E', message: '' } } },
    ],
    [
      'a case without value or error',
      {
        kind: 'case',
        id: 1,
        result: { id: 'a', output: '', outputTruncated: false, durationMs: 1 },
      },
    ],
    [
      'output past the limit',
      { kind: 'case', id: 1, result: { ...wireCase, output: 'x'.repeat(30_000) } },
    ],
    ['a negative time', { kind: 'case', id: 1, result: { ...wireCase, durationMs: -1 } }],
    ['an id that is not a count', { kind: 'started', id: -1 }],
    ['not an object', 'done'],
  ])('the page refuses %s from the frame', (_name, message) => {
    expect(parseFrameMessage(message)).toBeNull()
  })

  it('the frame refuses a run with an entry that is not a name', () => {
    expect(
      parsePageMessage({
        kind: 'run',
        id: 1,
        timeoutMs: 100,
        lang: 'js',
        code: '',
        entry: 'a;b',
        cases: [],
      }),
    ).toBeNull()
  })
})

describe('script result guards', () => {
  const script = {
    output: [
      { stream: 'stdout', text: 'a\n' },
      { stream: 'stderr', text: 'b\n' },
    ],
    outputTruncated: false,
    durationMs: 3,
  }

  it('accepts a script result and a script run', () => {
    expect(parseFrameMessage({ kind: 'script-result', id: 2, result: script })).not.toBeNull()
    expect(
      parseFrameMessage({ kind: 'script-result', id: 2, result: { ...script, value: num(1) } }),
    ).not.toBeNull()
    expect(
      parsePageMessage({ kind: 'run-script', id: 1, timeoutMs: 100, lang: 'ts', code: 'x' }),
    ).not.toBeNull()
  })

  it.each<[string, unknown]>([
    ['an unknown stream', { ...script, output: [{ stream: 'stdin', text: 'x' }] }],
    [
      'output past the cap',
      { ...script, output: [{ stream: 'stdout', text: 'x'.repeat(200_001) }] },
    ],
    [
      'too many pieces',
      { ...script, output: new Array(5001).fill({ stream: 'stdout', text: 'x' }) },
    ],
    ['a value and an error', { ...script, value: num(1), error: { name: 'E', message: '' } }],
    ['an extra key', { ...script, html: '<b>' }],
  ])('the page refuses %s', (_name, result) => {
    expect(parseFrameMessage({ kind: 'script-result', id: 1, result })).toBeNull()
  })

  it('the worker refuses a script result in place of a case', () => {
    expect(parseWorkerMessage({ kind: 'case', result: script })).toBeNull()
  })
})
