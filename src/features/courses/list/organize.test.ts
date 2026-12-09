import { describe, expect, it } from 'vitest'
import { organizeList, pickInProgress, type IndexedCourse, type IndexedLesson } from '@/vault'
import { courseEntry, courseStep, courseTouchedAt, type CourseEntry } from './organize'

function lesson(target: string, fields: Partial<IndexedLesson> = {}): IndexedLesson {
  return {
    target,
    path: `courses/x/${target}.md`,
    title: target,
    module: -1,
    done: false,
    activities: [],
    brokenActivities: 0,
    issues: [],
    ...fields,
  }
}

function course(folder: string, lessons: IndexedLesson[], fields: Partial<IndexedCourse> = {}) {
  const next = lessons.find((one) => !one.done)
  const made: IndexedCourse = {
    path: `courses/${folder}/course.md`,
    dir: `courses/${folder}`,
    title: folder,
    modules: [],
    lessons,
    done: lessons.filter((one) => one.done).length,
    total: lessons.length,
    next: next === undefined ? null : { target: next.target, path: next.path },
    size: 1,
    mtime: 1,
    issues: [],
    ...fields,
  }
  return made
}

const activity = (lastAt: string) => ({
  id: 'q-1',
  kind: 'quiz' as const,
  attempts: 1,
  correct: true,
  everCorrect: true,
  lastAt,
})

describe('courseTouchedAt', () => {
  it('is the latest of a lesson done, an answer and an opening on this device', () => {
    const grafos = course('grafos', [
      lesson('a', { done: true, doneAt: '2026-12-01T10:00:00.000Z' }),
      lesson('b', { activities: [activity('2026-12-03T10:00:00.000Z')] }),
    ])
    expect(courseTouchedAt(grafos)).toBe('2026-12-03T10:00:00.000Z')
    expect(courseTouchedAt(grafos, { at: '2026-12-05T08:00:00.000Z' })).toBe(
      '2026-12-05T08:00:00.000Z',
    )
  })

  it("is empty for a course nobody has touched (the file's own date does not count)", () => {
    expect(courseTouchedAt(course('novo', [lesson('a')], { mtime: 99 }))).toBe('')
  })
})

describe('courseEntry', () => {
  it('says a course is done only when every lesson of the outline is', () => {
    const done = course('feito', [lesson('a', { done: true, doneAt: '2026-12-01T00:00:00Z' })])
    expect(courseEntry(done).state).toBe('done')
    // An empty outline is not done: there is nothing to have studied.
    expect(courseEntry(course('vazio', [])).state).toBe('new')
  })

  it('says a course is begun when a lesson is done, an activity answered or a lesson opened', () => {
    expect(courseEntry(course('nada', [lesson('a')])).state).toBe('new')
    expect(
      courseEntry(course('meio', [lesson('a', { done: true, doneAt: 'x' }), lesson('b')])).state,
    ).toBe('doing')
    expect(
      courseEntry(course('resp', [lesson('a', { activities: [activity('2026-12-01')] })])).state,
    ).toBe('doing')
    expect(courseEntry(course('aberto', [lesson('a')]), { at: '2026-12-02' }).state).toBe('doing')
  })

  it('gives a course the same hue whatever its title', () => {
    const before = courseEntry(course('grafos', [], { title: 'Grafos' }))
    const after = courseEntry(course('grafos', [], { title: 'Grafos e árvores' }))
    expect(before.hue).toBe(after.hue)
  })
})

describe('courseStep', () => {
  const outline = course(
    'grafos',
    [
      lesson('a', { done: true, doneAt: '2026-12-01', moduleName: 'Base', module: 0 }),
      lesson('b', { module: 0, moduleName: 'Base', title: 'Vértices' }),
      lesson('c', { module: 1, moduleName: 'Busca', title: 'Árvores binárias' }),
      lesson('d', { path: null, title: 'A gerar' }),
    ],
    { modules: ['Base', 'Busca'] },
  )

  it("is the course's next lesson, with its module", () => {
    expect(courseStep(outline)).toEqual({
      target: 'b',
      title: 'Vértices',
      module: 'Base',
      path: 'courses/x/b.md',
      kind: 'next',
    })
  })

  it('is where you stopped: a lesson opened ahead of the next one, not done yet, said as such', () => {
    // Peeking at a later lesson does not make it the "next" one: it is "Onde parou".
    expect(courseStep(outline, { at: 'x', place: 'c' })).toMatchObject({
      target: 'c',
      module: 'Busca',
      kind: 'resume',
    })
    // The next lesson itself, opened, is still the next one.
    expect(courseStep(outline, { at: 'x', place: 'b' })).toMatchObject({
      target: 'b',
      kind: 'next',
    })
    // A lesson opened and then done, or one that left the outline, leaves the next one.
    expect(courseStep(outline, { at: 'x', place: 'a' })).toMatchObject({
      target: 'b',
      kind: 'next',
    })
    expect(courseStep(outline, { at: 'x', place: 'sumiu' })?.target).toBe('b')
  })

  it('names the first lesson of a course not begun, and a pending one as pending', () => {
    const fresh = course('novo', [lesson('x', { title: 'Boas-vindas' })])
    expect(courseStep(fresh)).toMatchObject({ target: 'x', kind: 'first' })
    const pending = course('gerar', [lesson('a', { done: true }), lesson('b', { path: null })])
    expect(courseStep(pending)).toMatchObject({ target: 'b', path: null })
    expect(courseStep(course('feito', [lesson('a', { done: true })]))).toBeNull()
  })
})

const at = (iso: string) => ({ at: iso })

function entries(): CourseEntry[] {
  return [
    courseEntry(
      course('arvores', [lesson('a', { done: true, doneAt: '2026-12-02' }), lesson('b')], {
        title: 'Árvores',
        category: ['Algoritmos'],
      }),
    ),
    courseEntry(course('redes', [lesson('a'), lesson('b')], { title: 'Redes' })),
    courseEntry(
      course('python', [lesson('a', { done: true, doneAt: '2026-12-01' })], { title: 'Python' }),
    ),
    courseEntry(
      course('sql', [lesson('a'), lesson('b'), lesson('c'), lesson('d')], { title: 'SQL' }),
      at('2026-12-04'),
    ),
  ]
}

describe('organizing the courses', () => {
  const titles = (list: CourseEntry[]) => list.map((entry) => entry.course.title)

  it('sorts by the last touched first, the untouched after by name', () => {
    expect(titles(organizeList(entries(), { query: '', filter: 'all', sort: 'touched' }))).toEqual([
      'SQL',
      'Árvores',
      'Python',
      'Redes',
    ])
  })

  it('sorts by name as Portuguese is ordered, accents ignored', () => {
    expect(titles(organizeList(entries(), { query: '', filter: 'all', sort: 'name' }))).toEqual([
      'Árvores',
      'Python',
      'Redes',
      'SQL',
    ])
  })

  it('sorts by the share done, the most advanced first', () => {
    expect(titles(organizeList(entries(), { query: '', filter: 'all', sort: 'progress' }))).toEqual(
      ['Python', 'Árvores', 'Redes', 'SQL'],
    )
  })

  it('keeps the courses of one state', () => {
    const only = (filter: 'doing' | 'new' | 'done') =>
      titles(organizeList(entries(), { query: '', filter, sort: 'name' }))
    expect(only('doing')).toEqual(['Árvores', 'SQL'])
    expect(only('new')).toEqual(['Redes'])
    expect(only('done')).toEqual(['Python'])
  })

  it('finds a course by a piece of its title or category, without case or accents', () => {
    const find = (query: string) =>
      titles(organizeList(entries(), { query, filter: 'all', sort: 'name' }))
    expect(find('arvo')).toEqual(['Árvores'])
    expect(find('  ALGORITMOS ')).toEqual(['Árvores'])
    expect(find('nada disso')).toEqual([])
  })
})

describe('the course to go on with', () => {
  it('is the course in progress touched last, and up to three others', () => {
    const list = [
      ...entries(),
      courseEntry(course('c1', [lesson('a')], { title: 'C1' }), at('2026-11-01')),
      courseEntry(course('c2', [lesson('a')], { title: 'C2' }), at('2026-11-02')),
    ]
    const picked = pickInProgress(list)
    expect(picked.main?.course.title).toBe('SQL')
    expect(picked.others.map((entry) => entry.course.title)).toEqual(['Árvores', 'C2', 'C1'])
  })

  it('is never a course opened with nothing to study (an empty outline)', () => {
    const empty = courseEntry(course('vazio', []), at('2026-12-09T10:00:00.000Z'))
    expect(empty.state).toBe('new')
    expect(pickInProgress([empty]).main).toBeNull()
  })

  it('is nothing when no course is in progress', () => {
    expect(pickInProgress([courseEntry(course('n', [lesson('a')]))])).toEqual({
      main: null,
      others: [],
    })
  })
})
