import { describe, expect, it } from 'vitest'
import {
  HOME_BLOCKS,
  closeDayEmphasis,
  homeRows,
  moveBlock,
  visibleBlocks,
  withoutHiddenAreas,
} from './blocks'

describe('homeRows', () => {
  it('puts "Para hoje" and "Continuar" side by side when they come one after the other', () => {
    expect(homeRows(['retention', 'today', 'continue', 'close-day'])).toEqual([
      ['retention'],
      ['today', 'continue'],
      ['close-day'],
    ])
    expect(homeRows(['continue', 'today'])).toEqual([['continue', 'today']])
  })

  it('gives each of them the whole row when something comes between them', () => {
    expect(homeRows(['today', 'retention', 'continue'])).toEqual([
      ['today'],
      ['retention'],
      ['continue'],
    ])
  })
})

describe('visibleBlocks', () => {
  it('keeps the shown blocks in order', () => {
    expect(
      visibleBlocks([
        { id: 'today', hidden: false },
        { id: 'retention', hidden: true },
        { id: 'study-now', hidden: false },
      ]),
    ).toEqual(['today', 'study-now'])
  })
})

describe('moveBlock', () => {
  it('moves one block and keeps the others in order', () => {
    const blocks = HOME_BLOCKS.map((id) => ({ id, hidden: false }))
    expect(moveBlock(blocks, 4, 1).map((block) => block.id)).toEqual([
      'study-now',
      'continue',
      'first-steps',
      'retention',
      'today',
      'close-day',
    ])
  })
})

describe('closeDayEmphasis', () => {
  it('stands out from 18 h, local time, until the day ends', () => {
    expect(closeDayEmphasis(new Date(2026, 11, 6, 17, 59))).toBe(false)
    expect(closeDayEmphasis(new Date(2026, 11, 6, 18, 0))).toBe(true)
    expect(closeDayEmphasis(new Date(2026, 11, 6, 23, 59))).toBe(true)
    expect(closeDayEmphasis(new Date(2026, 11, 7, 0, 30))).toBe(false)
  })
})

describe('blocks of hidden areas', () => {
  it('leaves out the blocks whose area is hidden from the navigation', () => {
    const all = [...HOME_BLOCKS]
    expect(withoutHiddenAreas(all, new Set())).toEqual(all)
    expect(withoutHiddenAreas(all, new Set(['tasks']))).toEqual(all.filter((id) => id !== 'today'))
    expect(withoutHiddenAreas(all, new Set(['review']))).toEqual(
      all.filter((id) => id !== 'retention'),
    )
    // "Continuar" holds the review of today and the last notes: it goes when both areas are hidden.
    expect(withoutHiddenAreas(all, new Set(['notes']))).toEqual(all)
    expect(withoutHiddenAreas(all, new Set(['notes', 'review']))).toEqual(
      all.filter((id) => id !== 'retention' && id !== 'continue'),
    )
  })
})
