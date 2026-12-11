import { FlaskConical } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineModule, type AnyModule } from '@/kernel'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { readNavigationLayout, writeNavigation } from '@/vault'
import { APP_MODULES, startModules } from '@/app/modules'
import { parseHash, routeHref, type Route } from '@/app/router'
import { probeModule } from '@/app/testing/probe-module'
import {
  areaCommands,
  areaIcon,
  areaLabel,
  areaOf,
  areaRoute,
  defaultNavLayout,
  hiddenAreaOf,
  hiddenCommands,
  hideArea,
  isHideable,
  navGroups,
  navLayoutOf,
  showArea,
  countedName,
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
    expect(navGroups().map((group) => [group.label, group.items.map(areaLabel)])).toEqual([
      ['Hoje', ['Início', 'Tarefas', 'Revisão']],
      ['Biblioteca', ['Notas', 'Cursos', 'Roadmaps', 'Flashcards', 'Leituras']],
      ['Prática', ['Problemas', 'Questões']],
      ['Escrita', ['Blog']],
    ])
    const all = navGroups().flatMap((group) => group.items)
    expect(new Set(all).size).toBe(all.length)
    expect(all).not.toContain('settings')
  })

  it('lead each destination to its screen', () => {
    const hrefs = navGroups()
      .flatMap((group) => group.items)
      .map((name) => routeHref(areaRoute(name)))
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
    expect(routeHref(areaRoute('settings'))).toBe('#/configuracoes/aparencia')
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
    expect(areaLabel(areaOf(readings()))).toBe('Leituras')
    expect(hiddenAreaOf(navLayoutOf(hideArea(defaultNavLayout(), 'readings')), readings())).toBe(
      'readings',
    )
    expect(hiddenAreaOf(defaultNavLayout(), readings())).toBeNull()
    // Saúde dos dados is reached from Configurações › Dados.
    expect(areaOf({ name: 'health' })).toBe('settings')
    expect(areaOf({ name: 'trash' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'courses/grafos/01-introducao.md' })).toBe('courses')
    expect(areaOf({ name: 'course', dir: 'courses/grafos' })).toBe('courses')
    expect(areaOf({ name: 'note', path: 'problems/Ilhas/problem.md' })).toBe('problems')
    expect(areaOf(parseHash('#/problems/Ilhas'))).toBe('problems')
    expect(areaOf({ name: 'module', module: 'questions', path: [], query: '' })).toBe('questions')
    expect(
      areaOf({
        name: 'module',
        module: 'questions',
        path: ['tema', 'courses', 'Go', 'aula.md'],
        query: '',
      }),
    ).toBe('questions')
    expect(areaOf({ name: 'note', path: 'questions/Redes.md' })).toBe('questions')
    expect(areaOf({ name: 'note', path: 'tracks/Grafos do zero.md' })).toBe('tracks')
    expect(areaOf(parseHash('#/tracks/Grafos%20do%20zero.md'))).toBe('tracks')
    expect(areaOf(parseHash('#/tracks'))).toBe('tracks')
    expect(areaOf({ name: 'decks', category: 'flashcards/Idiomas' })).toBe('decks')
    expect(areaOf({ name: 'deck', dir: 'flashcards/Idiomas/Verbos' })).toBe('decks')
    expect(areaOf({ name: 'note', path: 'flashcards/Idiomas/Verbos/deck.md' })).toBe('decks')
    expect(areaOf(parseHash('#/blog?marcador=Rust&pagina=2'))).toBe('blog')
    expect(areaOf(parseHash('#/blog/post/2026-12-02.md'))).toBe('blog')
    expect(areaOf({ name: 'note', path: 'blog/2026-12-02.md' })).toBe('blog')
    expect(areaOf({ name: 'review', start: true })).toBe('review')
    expect(areaOf(parseHash('#/tasks/hoje'))).toBe('tasks')
    expect(areaOf({ name: 'settings', section: 'dados' })).toBe('settings')
    expect(areaOf({ name: 'home' })).toBe('home')
  })

  it('show a count only when something waits, and name it for a screen reader', () => {
    expect(shownCount(null)).toBeNull()
    expect(shownCount(undefined)).toBeNull()
    expect(shownCount(0)).toBeNull()
    expect(shownCount(4)).toBe(4)
    expect(countedName('review', 1)).toBe('Revisão, 1 revisão para hoje')
    expect(countedName('review', 12)).toBe('Revisão, 12 revisões para hoje')
    expect(countedName('tasks', 3)).toBe('Tarefas, 3 tarefas para hoje')
    expect(countedName('notes', 3)).toBeNull()
  })
})

describe('Tarefas in the navigation', () => {
  it('is in Hoje after Início, leads to #/tasks, and hides "Ir para Tarefas" and "Anotar tarefa"', () => {
    expect(navGroups()[0]?.items.slice(0, 2)).toEqual(['home', 'tasks'])
    expect(areaLabel('tasks')).toBe('Tarefas')
    expect(routeHref(areaRoute('tasks'))).toBe('#/tasks')
    expect(areaCommands('tasks')).toEqual(['nav.tasks', 'tasks.capture'])
    const layout = navLayoutOf([{ group: 'today' }, { area: 'tasks', hidden: true }])
    expect([...hiddenCommands(layout)]).toEqual(
      expect.arrayContaining(['nav.tasks', 'tasks.capture']),
    )
  })
})

describe('the navigation layout', () => {
  it('is the default groups, every area shown, when the vault chose nothing', () => {
    const layout = navLayoutOf(null)
    expect(layout.groups).toEqual(navGroups())
    expect(layout.hidden.size).toBe(0)
    expect(defaultNavLayout().groups).toEqual(navGroups())
    expect(layout.entries[0]).toEqual({ group: 'today' })
    expect(layout.entries[1]).toEqual({ area: 'home' })
  })

  it('ships these groups, in this order, each with its areas in this order', () => {
    expect(
      defaultNavLayout().groups.map((group) => ({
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
    expect(defaultNavLayout().hidden.size).toBe(0)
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
    const hidden = navLayoutOf(hideArea(defaultNavLayout(), 'decks'))
    expect(hidden.hidden).toEqual(new Set(['decks']))
    expect(hidden.groups[1]?.items).toEqual(['notes', 'courses', 'tracks', 'readings'])
    expect(navLayoutOf(showArea(hidden, 'decks')).hidden.size).toBe(0)
    expect(navLayoutOf(hideArea(defaultNavLayout(), 'home')).hidden.size).toBe(0)
    expect(isHideable('home')).toBe(false)
    expect(isHideable('blog')).toBe(true)
  })

  it('says which palette commands belong to the hidden areas: going there and making its things', () => {
    const layout = navLayoutOf(hideArea(navLayoutOf(hideArea(defaultNavLayout(), 'notes')), 'blog'))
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
    expect(hiddenCommands(defaultNavLayout()).size).toBe(0)
  })

  it('gives each area a way there in the palette', () => {
    for (const name of navGroups().flatMap((group) => group.items)) {
      if (name === 'home') continue
      expect(areaCommands(name)).toContain(`nav.${name}`)
    }
  })

  it('names the hidden area a route belongs to, and nothing for a shown one', () => {
    const layout = navLayoutOf(hideArea(defaultNavLayout(), 'courses'))
    expect(hiddenAreaOf(layout, { name: 'course', dir: 'courses/grafos' })).toBe('courses')
    expect(hiddenAreaOf(layout, { name: 'note', path: 'courses/grafos/01.md' })).toBe('courses')
    expect(hiddenAreaOf(layout, parseHash('#/problems'))).toBeNull()
    expect(hiddenAreaOf(layout, { name: 'settings', section: 'aparencia' })).toBeNull()
  })
})

describe('the areas of the modules', () => {
  // The app with one more module, as a test installs the probe: over the app's own modules.
  const withModules = (...more: AnyModule[]) => {
    stop()
    stop = startModules([...APP_MODULES, ...more])
  }

  /** A module with an area only: where it goes in the navigation, and one command of each kind. */
  const areaModule = (id: string, group: 'library' | 'practice', order: number): AnyModule =>
    defineModule<null>({
      id,
      label: id,
      nav: { group, order, icon: FlaskConical },
      commands: [
        { id: `${id}.make`, title: 'Fazer', area: true, run: () => undefined },
        { id: `${id}.stay`, title: 'Ficar', run: () => undefined },
      ],
    })

  it('are today’s order with the app’s modules, Leituras where it always was', () => {
    expect(navGroups().map((group) => [group.id, group.items])).toEqual([
      ['today', ['home', 'tasks', 'review']],
      ['library', ['notes', 'courses', 'tracks', 'decks', 'readings']],
      ['practice', ['problems', 'questions']],
      ['writing', ['blog']],
    ])
    expect(areaLabel('readings')).toBe('Leituras')
    expect(routeHref(areaRoute('readings'))).toBe('#/leituras')
  })

  it('give a file inside a module’s folder to the module’s area', () => {
    const inProbe: Route[] = [
      { name: 'note', path: 'sonda/Ensaio.md' },
      { name: 'note', path: 'Sonda/sub/Ensaio.md' },
      { name: 'drawing', path: 'sonda/Fluxo.excalidraw' },
      { name: 'file', path: 'sonda/foto.png' },
    ]
    for (const route of inProbe) expect(areaOf(route)).toBe('notes')

    withModules(probeModule)

    for (const route of inProbe) expect(areaOf(route)).toBe('sonda')
    expect(areaOf({ name: 'note', path: 'sondas/Ensaio.md' })).toBe('notes')
    expect(areaOf({ name: 'note', path: 'sonda.md' })).toBe('notes')
  })

  it('put an installed module where it declares, with its name, icon and address', () => {
    withModules(probeModule)

    expect(navGroups().find((group) => group.id === 'practice')?.items).toEqual([
      'problems',
      'questions',
      'sonda',
    ])
    expect(defaultNavLayout().groups.find((group) => group.id === 'practice')?.items).toEqual([
      'problems',
      'questions',
      'sonda',
    ])
    expect(areaLabel('sonda')).toBe('Sonda')
    expect(areaIcon('sonda')).toBe(FlaskConical)
    expect(routeHref(areaRoute('sonda'))).toBe('#/sonda')
    // Every other group is as the app ships it.
    expect(navGroups().find((group) => group.id === 'library')?.items).toEqual([
      'notes',
      'courses',
      'tracks',
      'decks',
      'readings',
    ])
  })

  it('give a tie in order to the app’s area first', () => {
    withModules(areaModule('zeta', 'library', 20), areaModule('alfa', 'library', 40))

    expect(navGroups().find((group) => group.id === 'library')?.items).toEqual([
      'notes',
      'courses',
      'zeta',
      'tracks',
      'decks',
      'alfa',
      'readings',
    ])
    // Prática holds modules only: Problemas, then Questões.
    expect(navGroups().find((group) => group.id === 'practice')?.items).toEqual([
      'problems',
      'questions',
    ])
  })

  it('hide with their area only the commands that say so', () => {
    withModules(probeModule, areaModule('extra', 'library', 90))

    expect(areaCommands('readings')).toEqual(['nav.readings', 'readings.new'])
    expect(areaCommands('sonda')).toEqual(['nav.sonda', 'sonda.new'])
    expect(areaCommands('extra')).toEqual(['extra.make'])
    expect(areaCommands('nenhum')).toEqual([])
  })

  it('hide like any other area: its commands leave, and its screens say so', () => {
    withModules(probeModule)
    const layout = navLayoutOf(hideArea(defaultNavLayout(), 'sonda'))
    const probe: Route = { name: 'module', module: 'sonda', path: ['item', 'B'], query: '' }

    expect(layout.hidden).toEqual(new Set(['sonda']))
    expect(layout.groups.find((group) => group.id === 'practice')?.items).toEqual([
      'problems',
      'questions',
    ])
    expect([...hiddenCommands(layout)]).toEqual(['nav.sonda', 'sonda.new'])
    expect(hiddenAreaOf(layout, probe)).toBe('sonda')
    expect(hiddenAreaOf(defaultNavLayout(), probe)).toBeNull()
    expect(navLayoutOf(showArea(layout, 'sonda')).hidden.size).toBe(0)
  })

  it('move like any other area, and the layout keeps the place', () => {
    withModules(probeModule)
    const layout = navLayoutOf([
      { group: 'today' },
      { area: 'home' },
      { area: 'sonda' },
      { area: 'tasks' },
    ])

    expect(layout.groups[0]?.items).toEqual(['home', 'sonda', 'tasks', 'review'])
    expect(layout.groups.find((group) => group.id === 'practice')?.items).toEqual([
      'problems',
      'questions',
    ])
  })

  it('stay saved while the module is away, and come back where they were', async () => {
    const fs = createMemoryVaultFS()
    withModules(probeModule)
    const saved = await writeNavigation(
      fs,
      hideArea(
        navLayoutOf([{ group: 'today' }, { area: 'home' }, { area: 'sonda' }, { area: 'tasks' }]),
        'sonda',
      ),
    )

    // Without the module, its area is not shown, and saving another change keeps it in its place.
    withModules()
    const away = navLayoutOf(saved)
    expect(away.groups[0]?.items).toEqual(['home', 'tasks', 'review'])
    expect(away.hidden.size).toBe(0)
    await writeNavigation(fs, hideArea(away, 'decks'))
    const kept = (await readNavigationLayout(fs)).entries
    expect(kept?.slice(0, 4)).toEqual([
      { group: 'today' },
      { area: 'home' },
      { area: 'sonda', hidden: true },
      { area: 'tasks' },
    ])

    // The module back: hidden where it was.
    withModules(probeModule)
    const back = navLayoutOf(kept ?? null)
    expect(back.hidden).toEqual(new Set(['sonda', 'decks']))
    expect(back.entries.slice(0, 4)).toEqual([
      { group: 'today' },
      { area: 'home' },
      { area: 'sonda', hidden: true },
      { area: 'tasks' },
    ])
  })

  it('follow the registry, never what was installed when the app was loaded', () => {
    const before = navGroups()
    withModules(probeModule)
    expect(navGroups()).not.toEqual(before)
    stop()
    stop = startModules()
    expect(navGroups()).toEqual(before)
  })
})
