import { describe, expect, it } from 'vitest'
import type { ModuleMenuContext, ModuleMenuSource } from '@/kernel'
import type { MenuBarEntry, MenuBarItem } from '@/ui/menu-bar-entries'
import { separator } from '@/ui/menu-bar-entries'
import type { IndexedCourse, VaultIndex } from '@/vault'
import { FEW_COURSES, courseSummary, menu, type CourseSummary } from './menu'
import { formatCourses, type CoursesLocation } from './places'

// Cursos' menu in the menu bar, as the bar lists it today (src/app/shell/menubar/menus.test.ts,
// "menu bar: Cursos"): the same ids, words, order and disabled items. The context stands for the
// bar's (src/app/shell/menubar/menus.ts, moduleEntries): an item is current when it goes to the
// place on screen, and a list longer than the bar shows is cut with "Ver todos (N)…".

/** What the bar shows of a long list before "Ver todos…" (MENU_CAP in the bar). */
const BAR_CAP = 12

const key = (location: CoursesLocation) => JSON.stringify(formatCourses(location))

function context(here: CoursesLocation | null = null) {
  const went: CoursesLocation[] = []
  const item = (id: string, label: string, location: CoursesLocation): MenuBarItem => ({
    kind: 'item',
    id,
    label,
    current: here !== null && key(location) === key(here),
    onActivate: () => {
      went.push(location)
    },
  })
  const ctx: ModuleMenuContext<CoursesLocation> = {
    here,
    item,
    capped: (id, items, all) =>
      items.length <= BAR_CAP
        ? items
        : [
            ...items.slice(0, BAR_CAP),
            separator(`${id}-sep-all`),
            item(`${id}-all`, `Ver todos (${items.length.toLocaleString('pt-BR')})…`, all),
          ],
  }
  return { ctx, went }
}

const items = (entries: readonly MenuBarEntry[]): MenuBarItem[] =>
  entries.filter((entry): entry is MenuBarItem => entry.kind === 'item')

function item(entries: readonly MenuBarEntry[], label: string): MenuBarItem {
  const found = items(entries).find((candidate) => candidate.label === label)
  if (found === undefined) throw new Error(`no item ${label}`)
  return found
}

function course(dir: string, title: string, category?: string[], done = 0): CourseSummary {
  const summary: CourseSummary = {
    dir,
    title,
    done,
    total: 2,
    next: done < 2 ? { title: 'Aula 1', target: '01', path: `${dir}/01.md` } : null,
    lessons: [
      { title: 'Aula 1', target: '01', path: `${dir}/01.md`, done: done > 0 },
      { title: 'Aula 2', target: '02', path: null, done: false },
    ],
    lessonCount: 2,
  }
  if (category !== undefined) summary.category = category
  return summary
}

describe('menu bar: Cursos', () => {
  it('says it is reading until the courses are read, and when there are none', () => {
    const { ctx } = context()
    const cases: [CourseSummary[] | null, string, string][] = [
      [null, 'courses-loading', 'Lendo…'],
      [[], 'courses-none', 'Nenhum curso ainda'],
    ]
    for (const [data, id, label] of cases) {
      expect(menu.entries(ctx, data)).toEqual([{ kind: 'item', id, label, disabled: true }])
    }
  })

  it('lists a few courses directly, each with its next lesson and lessons', () => {
    const { ctx, went } = context()
    const courses = [course('courses/a', 'A', ['Backend']), course('courses/b', 'B', undefined, 1)]
    const entries = menu.entries(ctx, courses)
    expect(items(entries).map((entry) => [entry.id, entry.label, entry.meta, entry.name])).toEqual([
      ['course:courses/a', 'A', '0/2', 'A, 0 de 2'],
      ['course:courses/b', 'B', '1/2', 'B, 1 de 2'],
    ])
    const lessons = item(entries, 'B').children?.() ?? []
    expect(lessons.map((entry) => [entry.kind, entry.id])).toEqual([
      ['heading', 'courses/b-next-h'],
      ['item', 'courses/b-next'],
      ['separator', 'courses/b-sep'],
      ['heading', 'courses/b-lessons'],
      ['item', 'courses/b-lesson-0'],
      ['item', 'courses/b-lesson-1'],
    ])
    expect(lessons.map((entry) => (entry.kind === 'separator' ? '—' : entry.label))).toEqual([
      'Próxima aula',
      'Aula 1',
      '—',
      'Aulas',
      'Aula 1',
      'Aula 2',
    ])
    expect(
      items(lessons).map((entry) => [entry.label, entry.meta ?? '', entry.disabled ?? false]),
    ).toEqual([
      ['Aula 1', '', false],
      ['Aula 1', 'concluída', false],
      ['Aula 2', 'a gerar', true],
    ])
    item(entries, 'B').onActivate?.()
    items(lessons)[0]?.onActivate?.()
    expect(went).toEqual([
      { screen: 'course', dir: 'courses/b' },
      { screen: 'course', dir: 'courses/b', lesson: '01' },
    ])
  })

  it('says when a course has no lesson, when all are done, and when the next is not written', () => {
    const { ctx } = context()
    const empty: CourseSummary = { ...course('courses/e', 'E'), lessons: [], lessonCount: 0 }
    expect(item(menu.entries(ctx, [empty]), 'E').children?.()).toEqual([
      {
        kind: 'item',
        id: 'courses/e-none',
        label: 'O sumário ainda não tem aulas',
        disabled: true,
      },
    ])
    const done = course('courses/d', 'D', undefined, 2)
    expect(item(menu.entries(ctx, [done]), 'D').children?.()[0]).toEqual({
      kind: 'item',
      id: 'courses/d-done',
      label: 'Todas as aulas concluídas',
      disabled: true,
    })
    const pending: CourseSummary = {
      ...course('courses/p', 'P'),
      next: { title: 'Aula 2', target: '02', path: null },
    }
    expect(item(menu.entries(ctx, [pending]), 'P').children?.()[1]).toEqual({
      kind: 'item',
      id: 'courses/p-next',
      label: 'Aula 2',
      disabled: true,
      meta: 'a gerar',
    })
    // A course without progress to show has no count beside it.
    const none: CourseSummary = { ...course('courses/n', 'N'), total: 0 }
    expect(item(menu.entries(ctx, [none]), 'N').meta).toBeUndefined()
  })

  it('ends a course’s lessons with the whole course when it has more than it lists', () => {
    const { ctx, went } = context()
    const long: CourseSummary = { ...course('courses/l', 'L'), lessonCount: 20 }
    const lessons = item(menu.entries(ctx, [long]), 'L').children?.() ?? []
    expect(lessons.slice(-2).map((entry) => [entry.kind, entry.id])).toEqual([
      ['separator', 'courses/l-sep-all'],
      ['item', 'courses/l-all'],
    ])
    item(lessons, 'Ver o curso inteiro…').onActivate?.()
    expect(went).toEqual([{ screen: 'course', dir: 'courses/l' }])
  })

  it('with more courses, goes category → courses → lessons, every level a place', () => {
    const { ctx, went } = context()
    const courses = [
      course('courses/py', 'Python web', ['Backend', 'Python']),
      course('courses/api', 'FastAPI', ['backend', 'python']),
      course('courses/go', 'Go', ['Backend', 'Go']),
      course('courses/sql', 'SQL', ['Backend']),
      course('courses/react', 'React', ['Frontend']),
      course('courses/css', 'CSS', ['Frontend']),
      course('courses/alg', 'Álgebra'),
    ]
    expect(courses.length).toBeGreaterThan(FEW_COURSES)
    const entries = menu.entries(ctx, courses)
    expect(items(entries).map((entry) => [entry.id, entry.label, entry.meta, entry.name])).toEqual([
      ['category:backend', 'Backend', '4', 'Backend, 4'],
      ['category:frontend', 'Frontend', '2', 'Frontend, 2'],
      ['category:none', 'Sem categoria', '1', 'Sem categoria, 1'],
    ])
    const backend = item(entries, 'Backend')
    const inBackend = backend.children?.() ?? []
    expect(
      inBackend.map((entry) => [entry.id, entry.kind === 'separator' ? '—' : entry.label]),
    ).toEqual([
      ['category:backend/go', 'Go'],
      ['category:backend/python', 'Python'],
      ['category:backend-sep', '—'],
      ['course:courses/sql', 'SQL'],
    ])
    const python = item(inBackend, 'Python')
    const inPython = python.children?.() ?? []
    expect(items(inPython).map((entry) => entry.label)).toEqual(['Python web', 'FastAPI'])
    const lessons = item(inPython, 'FastAPI').children?.() ?? []
    backend.onActivate?.()
    python.onActivate?.()
    item(inPython, 'FastAPI').onActivate?.()
    items(lessons)[0]?.onActivate?.()
    item(entries, 'Sem categoria').onActivate?.()
    expect(went).toEqual([
      { screen: 'list', category: 'Backend' },
      { screen: 'list', category: 'Backend/Python' },
      { screen: 'course', dir: 'courses/api' },
      { screen: 'course', dir: 'courses/api', lesson: '01' },
      { screen: 'list', category: '' },
    ])
  })

  it('cuts a long list and ends it with "Ver todos"', () => {
    const { ctx, went } = context()
    const courses = Array.from({ length: 30 }, (_, index) =>
      course(`courses/c${String(index)}`, `Curso ${String(index)}`),
    )
    const entries = menu.entries(ctx, courses)
    expect(items(entries)).toHaveLength(BAR_CAP + 1)
    expect(entries.at(-2)).toEqual({ kind: 'separator', id: 'courses-sep-all' })
    const all = item(entries, 'Ver todos (30)…')
    expect(all.id).toBe('courses-all')
    all.onActivate?.()
    expect(went).toEqual([{ screen: 'list' }])
  })

  it('marks the course, the lesson or the category on screen', () => {
    const courses = [course('courses/a', 'A'), course('courses/b', 'B')]
    const onCourse = menu.entries(context({ screen: 'course', dir: 'courses/b' }).ctx, courses)
    expect(items(onCourse).map((entry) => entry.current)).toEqual([false, true])
    const onLesson = context({ screen: 'course', dir: 'courses/b', lesson: '01' }).ctx
    const lessons = item(menu.entries(onLesson, courses), 'B').children?.() ?? []
    expect(items(lessons).map((entry) => [entry.label, entry.current ?? false])).toEqual([
      ['Aula 1', true],
      ['Aula 1', true],
      ['Aula 2', false],
    ])
  })
})

describe('what the menu reads', () => {
  const indexed = {
    path: 'courses/x/course.md',
    dir: 'courses/x',
    title: 'X',
    category: ['Backend'],
    modules: [],
    lessons: [
      {
        target: '01',
        path: 'courses/x/01.md',
        title: 'Um',
        module: -1,
        done: true,
        activities: [],
        brokenActivities: 0,
        issues: [],
      },
      {
        target: '02',
        path: null,
        title: 'Dois',
        module: -1,
        done: false,
        activities: [],
        brokenActivities: 0,
        issues: [],
      },
    ],
    done: 1,
    total: 2,
    next: { target: '02', path: null },
    size: 1,
    mtime: 1,
    issues: [],
  } satisfies IndexedCourse

  it('reads a course of the index: progress, next lesson, its category', () => {
    expect(courseSummary(indexed)).toEqual({
      dir: 'courses/x',
      title: 'X',
      category: ['Backend'],
      done: 1,
      total: 2,
      next: { title: 'Dois', target: '02', path: null },
      lessons: [
        { title: 'Um', target: '01', path: 'courses/x/01.md', done: true },
        { title: 'Dois', target: '02', path: null, done: false },
      ],
      lessonCount: 2,
    })
  })

  it('keeps the first twelve lessons of a course, and how many it has', () => {
    const first = indexed.lessons[0]
    if (first === undefined) throw new Error('no lesson')
    const many: IndexedCourse = {
      ...indexed,
      lessons: Array.from({ length: 20 }, (_, index) => ({ ...first, target: String(index) })),
    }
    const summary = courseSummary(many)
    expect(summary.lessons).toHaveLength(12)
    expect(summary.lessonCount).toBe(20)
  })

  it('reads every course from the index, and again when the event log changes', async () => {
    const index = { courses: () => Promise.resolve([indexed]) } as unknown as VaultIndex
    const source = { index } as ModuleMenuSource
    expect(await menu.read?.(source)).toEqual([courseSummary(indexed)])
    expect(menu.log).toBe(true)
    expect(menu.anywhere).toBeUndefined()
  })
})
