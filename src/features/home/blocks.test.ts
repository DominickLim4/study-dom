import { describe, expect, it } from 'vitest'
import {
  HOME_BLOCKS,
  closeDayEmphasis,
  defaultBlockOrder,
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

describe('defaultBlockOrder', () => {
  it('is Início’s order of today when no module adds a block', () => {
    expect(defaultBlockOrder([])).toEqual([...HOME_BLOCKS])
  })

  it('puts a block at 35 between "retention" (30) and "today" (40)', () => {
    expect(defaultBlockOrder([{ id: 'sonda-resumo', order: 35 }])).toEqual([
      'study-now',
      'first-steps',
      'retention',
      'sonda-resumo',
      'today',
      'continue',
      'close-day',
    ])
  })

  it('puts the app’s block first on a tie, then the extra ones by id', () => {
    expect(
      defaultBlockOrder([
        { id: 'sonda-b', order: 40 },
        { id: 'blog', order: 40 },
        { id: 'decks', order: 5 },
        { id: 'sonda-a', order: 70 },
      ]),
    ).toEqual([
      'decks',
      'study-now',
      'first-steps',
      'retention',
      'today',
      'blog',
      'sonda-b',
      'continue',
      'close-day',
      'sonda-a',
    ])
  })
})

describe('blocks of modules', () => {
  it('gives a module’s block a row of its own', () => {
    expect(homeRows(['retention', 'sonda-resumo', 'today', 'continue'])).toEqual([
      ['retention'],
      ['sonda-resumo'],
      ['today', 'continue'],
    ])
  })

  it('keeps "Para hoje" and "Continuar" apart when a module’s block comes between them', () => {
    expect(homeRows(['today', 'sonda-resumo', 'continue'])).toEqual([
      ['today'],
      ['sonda-resumo'],
      ['continue'],
    ])
  })

  it('leaves out the block whose module’s area is hidden, and keeps one with no area', () => {
    const visible = ['retention', 'sonda-resumo', 'quiet', 'today']
    const extra = [
      { id: 'sonda-resumo', area: 'sonda' },
      { id: 'quiet', area: null },
    ]

    expect(withoutHiddenAreas(visible, new Set(), extra)).toEqual(visible)
    expect(withoutHiddenAreas(visible, new Set(['sonda']), extra)).toEqual([
      'retention',
      'quiet',
      'today',
    ])
    expect(withoutHiddenAreas(visible, new Set(['sonda', 'tasks', 'quiet']), extra)).toEqual([
      'retention',
      'quiet',
    ])
  })

  it('shows every block that is arranged and not hidden, a module’s too', () => {
    expect(
      visibleBlocks([
        { id: 'sonda-resumo', hidden: false },
        { id: 'today', hidden: true },
        { id: 'continue', hidden: false },
      ]),
    ).toEqual(['sonda-resumo', 'continue'])
  })
})
