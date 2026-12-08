import { describe, expect, it } from 'vitest'
import { dailyNoteDate, shownNoteSource, shownNoteTitle } from './daily-title'

const TODAY = '2026-12-08'

describe('dailyNoteDate', () => {
  it('reads the date of a daily note, and nothing of any other path', () => {
    expect(dailyNoteDate('daily/2026-12-07.md')).toBe('2026-12-07')
    expect(dailyNoteDate('Daily/2026-12-07.MD')).toBe('2026-12-07')
    expect(dailyNoteDate('notes/2026-12-07.md')).toBeNull()
    expect(dailyNoteDate('daily/2026/2026-12-07.md')).toBeNull()
    expect(dailyNoteDate('daily/2026-02-30.md')).toBeNull()
    expect(dailyNoteDate('daily/Ideias.md')).toBeNull()
  })
})

describe('shownNoteTitle', () => {
  const daily = (date: string) => shownNoteTitle({ path: `daily/${date}.md`, title: date }, TODAY)

  it('says a daily note by its day in words, today and yesterday by name', () => {
    expect(daily('2026-12-08')).toBe('Hoje, terça-feira, 8 de dezembro')
    expect(daily('2026-12-07')).toBe('Ontem, segunda-feira, 7 de dezembro')
    expect(daily('2026-12-06')).toBe('Domingo, 6 de dezembro')
    expect(daily('2026-12-09')).toBe('Quarta-feira, 9 de dezembro')
  })

  it('adds the year to a day of another year', () => {
    expect(daily('2025-12-31')).toBe('Quarta-feira, 31 de dezembro de 2025')
    expect(shownNoteTitle({ path: 'daily/2027-01-01.md', title: '2027-01-01' }, '2026-12-31')).toBe(
      'Sexta-feira, 1 de janeiro de 2027',
    )
  })

  it('leaves every other note its own title', () => {
    expect(shownNoteTitle({ path: 'notes/2026-12-08.md', title: '2026-12-08' }, TODAY)).toBe(
      '2026-12-08',
    )
    expect(shownNoteTitle({ path: 'notes/Heap.md', title: 'Heap' }, TODAY)).toBe('Heap')
  })
})

describe('shownNoteSource', () => {
  const daily = (date: string) => shownNoteSource({ path: `daily/${date}.md`, title: date }, TODAY)

  it('names a daily note as the diary of its day, for a task under it', () => {
    expect(daily('2026-12-08')).toBe('Diário de hoje')
    expect(daily('2026-12-07')).toBe('Diário de ontem')
    expect(daily('2026-12-01')).toBe('Diário de 1 de dezembro')
    expect(daily('2025-06-15')).toBe('Diário de 15 de junho de 2025')
  })

  it('leaves every other note its own title', () => {
    expect(shownNoteSource({ path: 'notes/Heap.md', title: 'Heap' }, TODAY)).toBe('Heap')
  })
})
