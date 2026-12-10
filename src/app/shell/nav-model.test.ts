import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startModules } from '@/app/modules'
import { routeHref, type Route } from '@/app/router'
import {
  AREA_COMMANDS,
  DEFAULT_NAV_LAYOUT,
  NAV_GROUPS,
  areaOf,
  hiddenAreaOf,
  hiddenCommands,
  hideArea,
  isHideable,
  navLayoutOf,
  showArea,
  countLabel,
  destinationLabel,
  destinationRoute,
  shownCount,
} from './nav-model'

// The app as it starts: its modules installed (Leituras is one).
let stop: () => void = () => undefined
beforeEach(() => {
  stop = startModules()
})
afterEach(() => {
  stop()
})

const readings = (path: string[] = []): Route => ({
  name: 'module',
  module: 'readings',
  path,
  query: '',
})

describe('the sidebar groups', () => {
  it('go in the order of a study day, each destination once, Configurações apart', () => {
    expect(NAV_GROUPS.map((group) => [group.label, group.items.map(destinationLabel)])).toEqual([
      ['Hoje', ['Início', 'Tarefas', 'Revisão']],
      ['Biblioteca', ['Notas', 'Cursos', 'Roadmaps', 'Flashcards', 'Leituras']],
      ['Prática', ['Problemas', 'Questões']],
      ['Escrita', ['Blog']],
    ])
    const all = NAV_GROUPS.flatMap((group) => group.items)
    expect(new Set(all).size).toBe(all.length)
    expect(all).not.toContain('settings')
  })

  it('lead each destination to its screen', () => {
    const hrefs = NAV_GROUPS.flatMap((group) => group.items).map((name) =>
      routeHref(destinationRoute(name)),
    )
    expect(hrefs).toEqual([
      '#/',
      '#/tasks',
      '#/review',
      '#/notes',
      '#/courses',
      '#/tracks',
      '#/flashcards',
      '#/leituras',
      '#/problems',
      '#/questions',
      '#/blog',
    ])
    expect(routeHref(destinationRoute('settings'))).toBe('#/configuracoes/aparencia')
  })

  it('mark the area of nested things: a lesson its course, a statement its problem', () => {
    expect(areaOf({ name: 'note', path: 'notes/estruturas/Grafos.md' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'daily/2026-12-01.md' })).toBe('notes')
    expect(areaOf({ name: 'drawing', path: 'drawings/BFS.excalidraw' })).toBe('notes')
    expect(areaOf({ name: 'file', path: 'attachments/bfs.png' })).toBe('notes')
    // Estudar agora starts from Início and belongs to it.
    expect(areaOf({ name: 'study' })).toBe('home')
    // Leituras, a module, is still the app's area of that name (its queue and a reading in it).
    expect(areaOf(readings())).toBe('readings')
    expect(areaOf(readings(['reading', 'Redes.md']))).toBe('readings')
    expect(destinationLabel(areaOf(readings()))).toBe('Leituras')
    expect(hiddenAreaOf(navLayoutOf(hideArea(DEFAULT_NAV_LAYOUT, 'readings')), readings())).toBe(
      'readings',
    )
    expect(hiddenAreaOf(DEFAULT_NAV_LAYOUT, readings())).toBeNull()
    // Saúde dos dados is reached from Configurações › Dados.
    expect(areaOf({ name: 'health' })).toBe('settings')
    expect(areaOf({ name: 'trash' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'courses/grafos/01-introducao.md' })).toBe('courses')
    expect(areaOf({ name: 'course', dir: 'courses/grafos' })).toBe('courses')
    expect(areaOf({ name: 'note', path: 'problems/Ilhas/problem.md' })).toBe('problems')
    expect(areaOf({ name: 'problem', dir: 'problems/Ilhas' })).toBe('problems')
    expect(areaOf({ name: 'questions' })).toBe('questions')
    expect(areaOf({ name: 'questions', topic: 'courses/Go/aula.md' })).toBe('questions')
    expect(areaOf({ name: 'note', path: 'questions/Redes.md' })).toBe('questions')
    expect(areaOf({ name: 'note', path: 'tracks/Grafos do zero.md' })).toBe('tracks')
    expect(areaOf({ name: 'track', path: 'tracks/Grafos do zero.md' })).toBe('tracks')
    expect(areaOf({ name: 'decks', category: 'flashcards/Idiomas' })).toBe('decks')
    expect(areaOf({ name: 'deck', dir: 'flashcards/Idiomas/Verbos' })).toBe('decks')
    expect(areaOf({ name: 'note', path: 'flashcards/Idiomas/Verbos/deck.md' })).toBe('decks')
    expect(areaOf({ name: 'blog', label: 'Rust', month: null, page: 2 })).toBe('blog')
    expect(areaOf({ name: 'post', path: 'blog/2026-12-02.md' })).toBe('blog')
    expect(areaOf({ name: 'note', path: 'blog/2026-12-02.md' })).toBe('blog')
    expect(areaOf({ name: 'review', start: true })).toBe('review')
    expect(areaOf({ name: 'tasks', view: 'hoje' })).toBe('tasks')
    expect(areaOf({ name: 'settings', section: 'dados' })).toBe('settings')
    expect(areaOf({ name: 'home' })).toBe('home')
  })

  it('show a count only when something waits, and name it for a screen reader', () => {
    expect(shownCount(null)).toBeNull()
    expect(shownCount(undefined)).toBeNull()
    expect(shownCount(0)).toBeNull()
    expect(shownCount(4)).toBe(4)
    expect(countLabel('review', 1)).toBe(', 1 revisão para hoje')
    expect(countLabel('review', 12)).toBe(', 12 revisões para hoje')
    expect(countLabel('tasks', 3)).toBe(', 3 tarefas para hoje')
  })
})

describe('the navigation layout', () => {
  it('is the default groups, every area shown, when the vault chose nothing', () => {
    const layout = navLayoutOf(null)
    expect(layout.groups).toEqual(NAV_GROUPS)
    expect(layout.hidden.size).toBe(0)
    expect(DEFAULT_NAV_LAYOUT.groups).toEqual(NAV_GROUPS)
    expect(layout.entries[0]).toEqual({ group: 'today' })
    expect(layout.entries[1]).toEqual({ area: 'home' })
  })

  it('ships these groups, in this order, each with its areas in this order', () => {
    expect(
      DEFAULT_NAV_LAYOUT.groups.map((group) => ({
        id: group.id,
        label: group.label,
        items: group.items,
      })),
    ).toEqual([
      { id: 'today', label: 'Hoje', items: ['home', 'tasks', 'review'] },
      {
        id: 'library',
        label: 'Biblioteca',
        items: ['notes', 'courses', 'tracks', 'decks', 'readings'],
      },
      { id: 'practice', label: 'Prática', items: ['problems', 'questions'] },
      { id: 'writing', label: 'Escrita', items: ['blog'] },
    ])
    expect(DEFAULT_NAV_LAYOUT.hidden.size).toBe(0)
  })

  it('follows the order and groups chosen, and leaves hidden areas out of the groups shown', () => {
    const layout = navLayoutOf([
      { group: 'today' },
      { area: 'home' },
      { area: 'review' },
      { group: 'practice' },
      { area: 'problems' },
      { area: 'courses' },
      { group: 'library' },
      { area: 'notes' },
      { area: 'decks', hidden: true },
      { area: 'tracks' },
      { area: 'readings' },
      { area: 'tasks', hidden: true },
      { group: 'writing' },
      { area: 'blog', hidden: true },
    ])
    expect(layout.groups.map((group) => [group.label, group.items])).toEqual([
      ['Hoje', ['home', 'review']],
      // Questões is not in this saved list: it joins the end of its own group, shown.
      ['Prática', ['problems', 'courses', 'questions']],
      ['Biblioteca', ['notes', 'tracks', 'readings']],
    ])
    expect([...layout.hidden].sort()).toEqual(['blog', 'decks', 'tasks'])
  })

  it('hides and shows one area, never Início', () => {
    const hidden = navLayoutOf(hideArea(DEFAULT_NAV_LAYOUT, 'decks'))
    expect(hidden.hidden).toEqual(new Set(['decks']))
    expect(hidden.groups[1]?.items).toEqual(['notes', 'courses', 'tracks', 'readings'])
    expect(navLayoutOf(showArea(hidden, 'decks')).hidden.size).toBe(0)
    expect(navLayoutOf(hideArea(DEFAULT_NAV_LAYOUT, 'home')).hidden.size).toBe(0)
    expect(isHideable('home')).toBe(false)
    expect(isHideable('blog')).toBe(true)
  })

  it('says which palette commands belong to the hidden areas: going there and making its things', () => {
    const layout = navLayoutOf(hideArea(navLayoutOf(hideArea(DEFAULT_NAV_LAYOUT, 'notes')), 'blog'))
    const commands = hiddenCommands(layout)
    expect([...commands].sort()).toEqual(
      [
        'blog.newPost',
        'drawings.new',
        'files.new-folder',
        'files.view',
        'nav.blog',
        'nav.notes',
        'notes.daily',
        'notes.new',
      ].sort(),
    )
    expect(hiddenCommands(DEFAULT_NAV_LAYOUT).size).toBe(0)
  })

  it('gives each area a way there in the palette', () => {
    for (const name of NAV_GROUPS.flatMap((group) => group.items)) {
      if (name === 'home') continue
      expect(AREA_COMMANDS[name]).toContain(`nav.${name}`)
    }
  })

  it('names the hidden area a route belongs to, and nothing for a shown one', () => {
    const layout = navLayoutOf(hideArea(DEFAULT_NAV_LAYOUT, 'courses'))
    expect(hiddenAreaOf(layout, { name: 'course', dir: 'courses/grafos' })).toBe('courses')
    expect(hiddenAreaOf(layout, { name: 'note', path: 'courses/grafos/01.md' })).toBe('courses')
    expect(hiddenAreaOf(layout, { name: 'problems' })).toBeNull()
    expect(hiddenAreaOf(layout, { name: 'settings', section: 'aparencia' })).toBeNull()
  })
})
