import { describe, expect, it } from 'vitest'
import {
  MAX_OPENED,
  organizeList,
  parseListPrefs,
  parseOpened,
  pickInProgress,
  progressState,
  withOpened,
  type ListEntry,
} from './list-view'

type Entry = ListEntry & { step: string | null }

const entry = (title: string, fields: Partial<Entry> = {}): Entry => ({
  title,
  words: [title],
  touchedAt: '',
  state: 'new',
  share: 0,
  step: 'próximo',
  ...fields,
})

const titles = (list: readonly ListEntry[]) => list.map((one) => one.title)

describe('progressState', () => {
  it('is done only when everything counted is done, and begun on any sign of study', () => {
    expect(progressState(3, 3, '')).toBe('done')
    expect(progressState(0, 0, '')).toBe('new')
    expect(progressState(1, 3, '')).toBe('doing')
    expect(progressState(0, 3, '2026-12-01')).toBe('doing')
    expect(progressState(0, 3, '')).toBe('new')
    // Nothing to study (an empty outline, a roadmap without blocks) is never begun, even opened.
    expect(progressState(0, 0, '2026-12-01T10:00:00.000Z')).toBe('new')
  })
})

describe('organizeList', () => {
  const list = [
    entry('Redes'),
    entry('Árvores', {
      touchedAt: '2026-12-02',
      state: 'doing',
      share: 0.5,
      words: ['Árvores', 'Algoritmos'],
    }),
    entry('SQL', { touchedAt: '2026-12-04', state: 'doing' }),
    entry('Python', { touchedAt: '2026-12-01', state: 'done', share: 1 }),
  ]
  it('orders by last touched, by name and by share done', () => {
    expect(titles(organizeList(list, { query: '', filter: 'all', sort: 'touched' }))).toEqual([
      'SQL',
      'Árvores',
      'Python',
      'Redes',
    ])
    expect(titles(organizeList(list, { query: '', filter: 'all', sort: 'name' }))).toEqual([
      'Árvores',
      'Python',
      'Redes',
      'SQL',
    ])
    expect(titles(organizeList(list, { query: '', filter: 'all', sort: 'progress' }))).toEqual([
      'Python',
      'Árvores',
      'Redes',
      'SQL',
    ])
  })

  it('keeps one state, and what the search finds in any of its words', () => {
    expect(titles(organizeList(list, { query: '  ÁRVO ', filter: 'all', sort: 'name' }))).toEqual([
      'Árvores',
    ])
    expect(titles(organizeList(list, { query: '', filter: 'doing', sort: 'name' }))).toEqual([
      'Árvores',
      'SQL',
    ])
    expect(titles(organizeList(list, { query: 'algo', filter: 'all', sort: 'name' }))).toEqual([
      'Árvores',
    ])
  })
})

describe('pickInProgress', () => {
  it('is the one in progress touched last and up to three after it', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map((name, at) =>
      entry(name, { state: 'doing', touchedAt: `2026-12-0${String(at + 1)}` }),
    )
    const picked = pickInProgress([...list, entry('novo'), entry('feito', { state: 'done' })])
    expect(picked.main?.title).toBe('e')
    expect(titles(picked.others)).toEqual(['d', 'c', 'b'])
    expect(pickInProgress([entry('novo')])).toEqual({ main: null, others: [] })
  })

  it('leaves out one in progress with no step to go on with', () => {
    const picked = pickInProgress([
      entry('sem passo', { state: 'doing', touchedAt: '2026-12-09', step: null }),
      entry('com passo', { state: 'doing', touchedAt: '2026-12-01' }),
    ])
    expect(picked.main?.title).toBe('com passo')
    expect(picked.others).toEqual([])
  })
})

describe('parseListPrefs', () => {
  it('reads the choices back, anything not understood taking its default', () => {
    expect(parseListPrefs({ filter: 'done', sort: 'name' })).toEqual({
      filter: 'done',
      sort: 'name',
    })
    expect(parseListPrefs({ filter: 'x', sort: 3 })).toEqual({ filter: 'all', sort: 'touched' })
    expect(parseListPrefs('nope')).toEqual({ filter: 'all', sort: 'touched' })
  })
})

describe('what was opened on this device', () => {
  it('remembers the latest last, forgetting the oldest beyond the limit', () => {
    let opened = parseOpened(undefined)
    for (let n = 0; n < MAX_OPENED + 2; n++) {
      opened = withOpened(
        opened,
        `c${String(n)}`,
        `2026-12-01T00:00:${String(n).padStart(2, '0')}Z`,
      )
    }
    expect(Object.keys(opened)).toHaveLength(MAX_OPENED)
    expect(opened['c0']).toBeUndefined()
    opened = withOpened(opened, 'c5', '2026-12-09T00:00:00Z', 'aula-3')
    expect(Object.keys(opened).at(-1)).toBe('c5')
    expect(opened['c5']).toEqual({ at: '2026-12-09T00:00:00Z', place: 'aula-3' })
  })

  it('keeps the place last open when it is opened again without one (its presentation)', () => {
    let opened = withOpened({}, 'c', '2026-12-01', 'aula-2')
    opened = withOpened(opened, 'c', '2026-12-02')
    expect(opened['c']).toEqual({ at: '2026-12-02', place: 'aula-2' })
  })

  it('drops what it does not understand when read back', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z')
    const read = parseOpened(
      {
        a: { at: '2026-12-01T10:00:00.000Z', place: 3 },
        b: 'nope',
        c: { at: '2026-12-02T10:00:00.000Z' },
        d: { at: 'x' },
        e: { at: '2026-13-45T99:00:00.000Z' },
      },
      now,
    )
    expect({ ...read }).toEqual({
      a: { at: '2026-12-01T10:00:00.000Z' },
      c: { at: '2026-12-02T10:00:00.000Z' },
    })
  })

  it('drops an opening dated in the future (beyond a clock a little ahead), so none sticks on top', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z')
    const read = parseOpened(
      {
        soon: { at: '2026-12-09T12:04:00.000Z' },
        stuck: { at: '9999-12-31T00:00:00.000Z' },
        tomorrow: { at: '2026-12-10T12:00:00.000Z' },
      },
      now,
    )
    expect(Object.keys(read)).toEqual(['soon'])
  })

  it('keeps keys that are names of an object’s own, safely', () => {
    const read = parseOpened(
      JSON.parse(
        '{"__proto__": {"at": "2026-12-01T10:00:00.000Z"}, "constructor": {"at": "2026-12-02T10:00:00.000Z"}}',
      ),
      Date.parse('2026-12-09T12:00:00.000Z'),
    )
    expect(Object.keys(read).sort()).toEqual(['__proto__', 'constructor'])
    const inherited = 'constructor'
    expect(read[inherited]).toEqual({ at: '2026-12-02T10:00:00.000Z' })
  })
})
