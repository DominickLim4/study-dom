import { describe, expect, it } from 'vitest'
import {
  callText,
  checkCallArgs,
  emptyProblemDraft,
  entryOf,
  isDraftDirty,
  newProblemOf,
  type ProblemDraft,
} from './model'

function draft(patch: Partial<ProblemDraft>): ProblemDraft {
  return { ...emptyProblemDraft(), ...patch }
}

describe('the problem guide model', () => {
  it('reads arguments as in a call, and says what to fix', () => {
    expect(checkCallArgs('[2, 7, 11, 15], 9')).toEqual({ ok: true, value: [[2, 7, 11, 15], 9] })
    expect(checkCallArgs('')).toEqual({ ok: true, value: [] })
    const quotes = checkCallArgs("'abc'")
    expect(quotes.ok ? '' : quotes.message).toMatch(/aspas duplas/)
    const python = checkCallArgs('True')
    expect(python.ok ? '' : python.message).toMatch(/true, false e null/)
    expect(callText('twoSum', [[2, 7], 9])).toBe('twoSum([2,7], 9)')
  })

  it('is dirty once something is typed, and not before', () => {
    expect(isDraftDirty(emptyProblemDraft())).toBe(false)
    expect(isDraftDirty(draft({ title: 'Dobro' }))).toBe(true)
    expect(isDraftDirty(draft({ cases: [{ key: 'a', name: '', args: '1', expected: '' }] }))).toBe(
      true,
    )
  })

  it('gives the vault input with the filled cases only, or null while a cell is wrong', () => {
    const base = draft({
      title: 'Two Sum',
      difficulty: 'easy',
      topics: 'arrays, hash',
      statement: 'Ache os dois.',
      cases: [
        { key: 'a', name: 'básico', args: '[2, 7, 11, 15], 9', expected: '[0, 1]' },
        { key: 'b', name: '', args: '', expected: '' },
        { key: 'c', name: '', args: '[3, 3], 6', expected: '[0,1]' },
      ],
    })
    expect(entryOf(base)).toBe('twoSum')
    expect(newProblemOf(base)).toEqual({
      title: 'Two Sum',
      difficulty: 'easy',
      topics: ['arrays', 'hash'],
      patterns: [],
      statement: 'Ache os dois.',
      entry: 'twoSum',
      lang: 'js',
      cases: [
        { name: 'básico', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
        { args: [[3, 3], 6], expected: [0, 1] },
      ],
    })
    expect(
      newProblemOf({ ...base, cases: [{ key: 'x', name: '', args: '[1', expected: '1' }] }),
    ).toBeNull()
    expect(newProblemOf({ ...base, entry: 'class' })).toBeNull()
    expect(newProblemOf({ ...base, source: 'ftp://x' })).toBeNull()
    expect(newProblemOf({ ...base, title: '???' })).toBeNull()
  })
})
