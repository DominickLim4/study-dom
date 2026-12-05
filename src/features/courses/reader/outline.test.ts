import { describe, expect, it } from 'vitest'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { buildOutline, filterWords, foldText, lessonPlace, moduleOf, sameTarget } from './outline'
import {
  DEFAULT_READER_PREFS,
  MAX_REMEMBERED_COURSES,
  courseKey,
  moduleKey,
  parseReaderPrefs,
  withModuleOpen,
  withModuleRenamed,
} from './prefs'

function lesson(target: string, title: string, module: number, extra: Partial<IndexedLesson> = {}) {
  return {
    target,
    path: `courses/grafos/${target}.md`,
    title,
    module,
    id: `l-${target}`,
    done: false,
    activities: [],
    brokenActivities: 0,
    issues: [],
    ...extra,
  } satisfies IndexedLesson
}

const lessons: IndexedLesson[] = [
  lesson('00-boas-vindas', 'Boas-vindas', -1, { done: true }),
  lesson('01-vertices', 'Vértices e arestas', 0, { done: true }),
  lesson('02-representacao', 'Representação', 0),
  lesson('03-largura', 'Busca em largura', 1),
  lesson('04-profundidade', 'Busca em profundidade', 1, { path: null }),
  lesson('05-dijkstra', 'Caminho mínimo', 2),
]

const course: IndexedCourse = {
  path: 'courses/grafos/course.md',
  dir: 'courses/grafos',
  title: 'Grafos',
  id: 'c-grafos',
  modules: ['Fundamentos', 'Buscas', 'Caminhos', 'Extras'],
  lessons,
  done: 2,
  total: 6,
  next: { target: '02-representacao', path: 'courses/grafos/02-representacao.md' },
  size: 100,
  mtime: 1,
  issues: [],
}

describe('the outline of a course', () => {
  it('groups loose lessons first, then modules in order, numbered through the outline', () => {
    const outline = buildOutline(course, { current: '03-largura' })
    expect(outline.loose.map((item) => [item.number, item.lesson.title])).toEqual([
      [1, 'Boas-vindas'],
    ])
    expect(outline.modules.map((module) => module.title)).toEqual([
      'Fundamentos',
      'Buscas',
      'Caminhos',
      'Extras',
    ])
    expect(outline.modules[1]?.lessons.map((item) => item.number)).toEqual([4, 5])
    // A module without lessons yet is still a module of the outline.
    expect(outline.modules[3]?.lessons).toEqual([])
    expect([outline.done, outline.total]).toEqual([2, 6])
  })

  it('counts each module and marks the current lesson, the pending one and the current module', () => {
    const outline = buildOutline(course, { current: '03-LARGURA' })
    const [fundamentos, buscas] = outline.modules
    expect([fundamentos?.done, fundamentos?.total]).toEqual([1, 2])
    expect([buscas?.done, buscas?.total]).toEqual([0, 2])
    expect(buscas?.current).toBe(true)
    expect(fundamentos?.current).toBe(false)
    expect(buscas?.lessons.map((item) => [item.current, item.pending])).toEqual([
      [true, false],
      [false, true],
    ])
  })

  it('opens the current lesson’s module by itself, and the next lesson’s on the presentation', () => {
    const reading = buildOutline(course, { current: '05-dijkstra' })
    expect(reading.modules.map((module) => module.open)).toEqual([false, false, true, false])
    const overview = buildOutline(course, { current: null })
    expect(overview.modules.map((module) => module.open)).toEqual([true, false, false, false])
  })

  it('keeps the modules as the person left them, the current one included', () => {
    const outline = buildOutline(course, {
      current: '03-largura',
      opened: { [moduleKey('Buscas')]: false, [moduleKey(' caminhos ')]: true },
    })
    expect(outline.modules.map((module) => module.open)).toEqual([false, false, true, false])
  })

  it('filters lessons by words, without case or accents, and opens what is left', () => {
    const outline = buildOutline(course, {
      current: '01-vertices',
      filter: '  BUSCA larg ',
      opened: { [moduleKey('Buscas')]: false },
    })
    expect(outline.filtering).toBe(true)
    expect(outline.loose).toEqual([])
    expect(outline.modules.map((module) => [module.title, module.open])).toEqual([['Buscas', true]])
    expect(outline.modules[0]?.lessons.map((item) => item.lesson.title)).toEqual([
      'Busca em largura',
    ])
    // The counts stay the module's own.
    expect(outline.modules[0]?.total).toBe(2)
    expect(
      buildOutline(course, { current: null, filter: 'vertices' }).modules[0]?.lessons,
    ).toHaveLength(1)
  })

  it('keeps every lesson of a module whose name matches the filter', () => {
    const outline = buildOutline(course, { current: null, filter: 'caminhos' })
    expect(outline.modules.map((module) => module.title)).toEqual(['Caminhos'])
    const extras = buildOutline(course, { current: null, filter: 'extra' })
    expect(extras.modules.map((module) => [module.title, module.lessons.length])).toEqual([
      ['Extras', 0],
    ])
    expect(extras.empty).toBe(false)
  })

  it('says when a filter leaves nothing', () => {
    const outline = buildOutline(course, { current: null, filter: 'árvore' })
    expect(outline.empty).toBe(true)
    expect(buildOutline(course, { current: null, filter: '   ' }).filtering).toBe(false)
  })

  it('finds a lesson’s place, its neighbours and its module', () => {
    const place = lessonPlace(course, '03-Largura')
    expect(place?.index).toBe(3)
    expect(place?.previous?.title).toBe('Representação')
    expect(place?.next?.title).toBe('Busca em profundidade')
    expect(lessonPlace(course, '00-boas-vindas')?.previous).toBeNull()
    expect(lessonPlace(course, '05-dijkstra')?.next).toBeNull()
    expect(lessonPlace(course, 'nada')).toBeNull()
    expect(moduleOf(course, '04-profundidade')).toBe('Buscas')
    expect(moduleOf(course, '00-boas-vindas')).toBeNull()
    expect(moduleOf(course, 'nada')).toBeNull()
  })

  it('folds text and targets for comparison', () => {
    expect(foldText('Ação Rápida')).toBe('acao rapida')
    expect(filterWords('  Busca   Larga ')).toEqual(['busca', 'larga'])
    expect(sameTarget('Aula-É', 'aula-é')).toBe(true)
  })
})

describe('what the course screen remembers on the device', () => {
  it('reads back what it wrote, and defaults anything it does not understand', () => {
    expect(parseReaderPrefs(undefined)).toEqual(DEFAULT_READER_PREFS)
    expect(parseReaderPrefs([1])).toEqual(DEFAULT_READER_PREFS)
    expect(
      parseReaderPrefs({
        collapsed: true,
        width: 'wide',
        modules: { 'courses/grafos': { buscas: false, fundamentos: true, ruim: 'sim' }, x: 3 },
      }),
    ).toEqual({
      collapsed: true,
      width: 'wide',
      modules: { 'courses/grafos': { buscas: false, fundamentos: true } },
    })
    expect(parseReaderPrefs({ collapsed: 'sim', width: 'huge', modules: [] })).toEqual(
      DEFAULT_READER_PREFS,
    )
  })

  it('remembers a module open or closed, the latest course last, and forgets the oldest', () => {
    const grafos = courseKey('courses/Grafos')
    let prefs = withModuleOpen(DEFAULT_READER_PREFS, grafos, 'buscas', false)
    prefs = withModuleOpen(prefs, 'courses/heaps', 'base', true)
    prefs = withModuleOpen(prefs, grafos, 'buscas', true)
    expect(prefs.modules).toEqual({
      'courses/heaps': { base: true },
      'courses/grafos': { buscas: true },
    })
    expect(Object.keys(prefs.modules)).toEqual(['courses/heaps', 'courses/grafos'])
    for (let n = 0; n < MAX_REMEMBERED_COURSES; n++) {
      prefs = withModuleOpen(prefs, `courses/c${String(n)}`, 'm', true)
    }
    expect(Object.keys(prefs.modules)).toHaveLength(MAX_REMEMBERED_COURSES)
    expect(prefs.modules['courses/heaps']).toBeUndefined()
    // Reading back keeps the same limit.
    expect(Object.keys(parseReaderPrefs(prefs).modules)).toHaveLength(MAX_REMEMBERED_COURSES)
  })
})

describe('a module renamed in the write mode', () => {
  it('keeps the open state the person left it in, under its new name', () => {
    const grafos = courseKey('courses/grafos')
    let prefs = withModuleOpen(DEFAULT_READER_PREFS, grafos, moduleKey('Buscas'), false)
    prefs = withModuleOpen(prefs, grafos, moduleKey('Base'), true)

    const renamed = withModuleRenamed(prefs, grafos, 'Buscas', 'Percursos  em grafos')

    expect(renamed.modules[grafos]).toEqual({
      [moduleKey('Base')]: true,
      [moduleKey('Percursos em grafos')]: false,
    })
  })

  it('changes nothing for a module never opened or closed, or a name that keys the same', () => {
    const grafos = courseKey('courses/grafos')
    const prefs = withModuleOpen(DEFAULT_READER_PREFS, grafos, moduleKey('Base'), true)
    expect(withModuleRenamed(prefs, grafos, 'Outro', 'Novo')).toBe(prefs)
    expect(withModuleRenamed(prefs, grafos, 'Base', 'base')).toBe(prefs)
  })
})
