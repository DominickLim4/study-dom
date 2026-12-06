import { describe, expect, it } from 'vitest'
import type { CatalogEntry } from '@/vault'
import {
  RECENT_LIMIT,
  parseRecent,
  recentKeyOf,
  recentKeyOfRoute,
  routeOf,
  withRecent,
  type Findable,
} from './findables'

const problem: CatalogEntry = {
  kind: 'problem',
  path: 'problems/two-sum/problem.md',
  dir: 'problems/two-sum',
  title: 'Soma de dois',
}
const course: CatalogEntry = {
  kind: 'course',
  path: 'courses/grafos/course.md',
  dir: 'courses/grafos',
  title: 'Grafos',
}
const lesson: CatalogEntry = {
  kind: 'lesson',
  path: 'courses/grafos/01-Intro.md',
  dir: 'courses/grafos',
  target: '01-Intro',
  title: 'Introdução',
  context: 'Grafos',
}
const deck: CatalogEntry = {
  kind: 'deck',
  path: 'flashcards/Python/deck.md',
  dir: 'flashcards/Python',
  title: 'Python',
}
const roadmap: CatalogEntry = { kind: 'roadmap', path: 'tracks/backend.md', title: 'Backend' }
const note: Findable = { kind: 'note', path: 'notes/Grafos.md', title: 'Grafos' }
const reading: CatalogEntry = { kind: 'reading', path: 'reading/Redes.md', title: 'Redes' }

describe('routeOf', () => {
  it('opens each kind on its own screen', () => {
    expect(routeOf(note)).toEqual({ name: 'note', path: 'notes/Grafos.md' })
    expect(routeOf(problem)).toEqual({ name: 'problem', dir: 'problems/two-sum' })
    expect(routeOf(course)).toEqual({ name: 'course', dir: 'courses/grafos' })
    expect(routeOf(lesson)).toEqual({ name: 'course', dir: 'courses/grafos', lesson: '01-Intro' })
    expect(routeOf(deck)).toEqual({ name: 'deck', dir: 'flashcards/Python' })
    expect(routeOf(roadmap)).toEqual({ name: 'track', path: 'tracks/backend.md' })
    // A reading opens the queue at its row: its state and its link are there, the note one step on.
    expect(routeOf(reading)).toEqual({ name: 'readings', reading: 'reading/Redes.md' })
  })
})

describe('recent keys', () => {
  it('gives a thing and the route that shows it the same key', () => {
    for (const item of [note, problem, course, lesson, deck, roadmap, reading]) {
      expect(recentKeyOfRoute(routeOf(item))).toBe(recentKeyOf(item))
    }
  })

  it('keeps one key for a place shown in another mode, module or case', () => {
    expect(
      recentKeyOfRoute({ name: 'course', dir: 'Courses/Grafos', lesson: '01-intro', write: true }),
    ).toBe(recentKeyOf(lesson))
    expect(recentKeyOfRoute({ name: 'course', dir: 'courses/grafos', module: 'Base' })).toBe(
      recentKeyOf(course),
    )
  })

  it('has no key for screens that are not one thing', () => {
    expect(recentKeyOfRoute({ name: 'home' })).toBeNull()
    expect(recentKeyOfRoute({ name: 'problems' })).toBeNull()
    expect(recentKeyOfRoute({ name: 'readings' })).toBeNull()
    expect(recentKeyOfRoute({ name: 'decks', category: 'flashcards' })).toBeNull()
  })
})

describe('the recent list on the device', () => {
  it('puts the newest first, once, and keeps at most RECENT_LIMIT', () => {
    let list: readonly string[] = []
    for (let n = 0; n < RECENT_LIMIT + 5; n++) list = withRecent(list, `note:notes/${String(n)}.md`)
    list = withRecent(list, 'note:notes/20.md')
    expect(list).toHaveLength(RECENT_LIMIT)
    expect(list[0]).toBe('note:notes/20.md')
    expect(list.filter((key) => key === 'note:notes/20.md')).toHaveLength(1)
    expect(list.at(-1)).toBe('note:notes/5.md')
  })

  it('returns the same list when the newest is already first', () => {
    const list = ['problem:problems/a', 'note:notes/b.md']
    expect(withRecent(list, 'problem:problems/a')).toBe(list)
  })

  it('reads what the device kept, and the old list of notes when there is nothing newer', () => {
    expect(parseRecent({ v: 1, items: ['deck:flashcards/a', 3, 'note:x.md'] }, null)).toEqual([
      'deck:flashcards/a',
      'note:x.md',
    ])
    expect(parseRecent(undefined, ['notes/a.md', 7, 'notes/b.md'])).toEqual([
      'note:notes/a.md',
      'note:notes/b.md',
    ])
    expect(parseRecent({ v: 2, items: ['x'] }, null)).toEqual([])
    expect(parseRecent('lixo', 'lixo')).toEqual([])
  })
})
