import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getModules, loadModuleMenu, type ModuleMenu } from '@/kernel'
import { APP_MODULES, startModules } from '@/app/modules'
import { probeModule, type ProbeLocation } from '@/app/testing/probe-module'
import type { MenuBarEntry, MenuBarItem, MenuBarMenu } from '@/ui/MenuBar'
import type { IndexedCourse, IndexedProblem } from '@/vault'
import { parseHash, routeHref, type Route } from '@/app/router'
import {
  MENU_CAP,
  NO_MENU_DATA,
  areasTouched,
  courseSummary,
  notesSummary,
  type CourseSummary,
  type MenuData,
} from './data'
import { defaultNavLayout, hideArea, navLayoutOf } from '@/app/shell/nav-model'
import { problemsSummary } from '@/features/problems/menu'
import { FEW_COURSES, buildMenus, type MenuContext } from './menus'

// The app as it starts: its modules installed (Leituras is one, and an area of the bar).
let stopModules: () => void = () => undefined
beforeEach(() => {
  stopModules = startModules()
})
afterEach(() => {
  stopModules()
})

function context(route: Route = { name: 'home' }) {
  const went: Route[] = []
  const revealed: string[] = []
  let daily = 0
  const ctx: MenuContext = {
    route,
    today: '2026-12-02',
    counts: { tasks: 3, review: 0 },
    go: (next) => went.push(next),
    openDaily: () => {
      daily++
    },
    revealFolder: (path) => revealed.push(path),
    icons: {
      home: null,
      tasks: null,
      review: null,
      notes: null,
      courses: null,
      tracks: null,
      decks: null,
      readings: null,
      problems: null,
      questions: null,
      blog: null,
      settings: null,
    },
  }
  return { ctx, went, revealed, daily: () => daily }
}

function menu(menus: MenuBarMenu[], id: string): MenuBarMenu {
  const found = menus.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`no menu ${id}`)
  return found
}

const items = (entries: readonly MenuBarEntry[]): MenuBarItem[] =>
  entries.filter((entry): entry is MenuBarItem => entry.kind === 'item')

function item(entries: readonly MenuBarEntry[], label: string): MenuBarItem {
  const found = items(entries).find((candidate) => candidate.label === label)
  if (found === undefined) {
    throw new Error(
      `no item ${label} in ${items(entries)
        .map((entry) => entry.label)
        .join(', ')}`,
    )
  }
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

const data = (patch: Partial<MenuData>): MenuData => ({ ...NO_MENU_DATA, ...patch })

describe('menu bar: the top items', () => {
  it('lists the destinations in the groups’ order, then Configurações at the end', () => {
    const { ctx, went } = context({ name: 'course', dir: 'courses/x' })
    const menus = buildMenus(NO_MENU_DATA, ctx)
    expect(menus.map((entry) => entry.label)).toEqual([
      'Início',
      'Tarefas',
      'Revisão',
      'Notas',
      'Cursos',
      'Roadmaps',
      'Flashcards',
      'Leituras',
      'Problemas',
      'Questões',
      'Blog',
      'Configurações',
    ])
    expect(menus.filter((entry) => entry.groupStart === true).map((entry) => entry.id)).toEqual([
      'notes',
      'problems',
      'blog',
    ])
    expect(menu(menus, 'courses').current).toBe(true)
    expect(menu(menus, 'settings').end).toBe(true)
    // Tarefas carries today's count as the sidebar does; a zero count shows nothing.
    expect(menu(menus, 'tasks').meta).toBe('3')
    expect(menu(menus, 'tasks').name).toBe('Tarefas, 3 tarefas para hoje')
    expect(menu(menus, 'review').meta).toBeUndefined()
    menu(menus, 'courses').onActivate()
    menu(menus, 'decks').onActivate()
    expect(went).toEqual([{ name: 'courses' }, { name: 'decks', category: 'flashcards' }])
  })

  it('follows the layout the person chose: its order and groups, hidden areas left out', () => {
    const { ctx } = context()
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
      { area: 'tasks', hidden: true },
      { group: 'writing' },
      { area: 'blog', hidden: true },
    ])
    const menus = buildMenus(NO_MENU_DATA, { ...ctx, layout })
    expect(menus.map((entry) => entry.id)).toEqual([
      'home',
      'review',
      'problems',
      'courses',
      // Not in the saved list: it joins the end of its own group (Prática), shown.
      'questions',
      'notes',
      'tracks',
      'readings',
      'settings',
    ])
    expect(menus.filter((entry) => entry.groupStart === true).map((entry) => entry.id)).toEqual([
      'problems',
      'notes',
    ])
  })

  it('offers on a right click to hide an area and to organize them all; Início only organizes', () => {
    const hid: string[] = []
    let organized = 0
    const { ctx } = context()
    const menus = buildMenus(NO_MENU_DATA, {
      ...ctx,
      areaActions: {
        hide: (name) => hid.push(name),
        organize: () => {
          organized++
        },
      },
    })
    const courses = menu(menus, 'courses').context ?? []
    expect(courses.map((entry) => entry.label)).toEqual(['Ocultar Cursos', 'Organizar áreas…'])
    courses[0]?.onSelect()
    courses[1]?.onSelect()
    expect(hid).toEqual(['courses'])
    expect(organized).toBe(1)
    expect((menu(menus, 'home').context ?? []).map((entry) => entry.label)).toEqual([
      'Organizar áreas…',
    ])
    expect((menu(menus, 'settings').context ?? []).map((entry) => entry.label)).toEqual([
      'Organizar áreas…',
    ])
    expect(menu(buildMenus(NO_MENU_DATA, ctx), 'courses').context).toBeUndefined()
  })

  it('leaves "Nota de hoje" out of Início while Notas is hidden', () => {
    const { ctx } = context()
    const layout = navLayoutOf(hideArea(defaultNavLayout(), 'notes'))
    const labels = items(menu(buildMenus(NO_MENU_DATA, { ...ctx, layout }), 'home').entries()).map(
      (entry) => entry.label,
    )
    expect(labels).toEqual(['Início', 'Perfil'])
  })

  it('says it is reading while an area has not been read yet', () => {
    const { ctx } = context()
    const menus = buildMenus(NO_MENU_DATA, ctx)
    for (const id of ['notes', 'courses', 'decks']) {
      expect(
        items(menu(menus, id).entries()).map((entry) => [entry.label, entry.disabled]),
      ).toEqual([['Lendo…', true]])
    }
  })
})

/** The menus of these modules, as the bar has them once their code arrived. */
async function moduleMenus(
  ...ids: string[]
): Promise<ReadonlyMap<string, ModuleMenu<unknown, unknown>>> {
  const loaded = new Map<string, ModuleMenu<unknown, unknown>>()
  for (const id of ids) {
    const definition = getModules().byId(id)
    if (definition === undefined) throw new Error(`no module ${id}`)
    loaded.set(id, await loadModuleMenu(definition))
  }
  return loaded
}

describe('menu bar: Leituras', () => {
  it('leads to the reading queue, the current place while it is shown', async () => {
    const queueRoute: Route = { name: 'module', module: 'readings', path: [], query: '' }
    const { ctx, went } = context(queueRoute)
    const menus = buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: await moduleMenus('readings') })
    expect(menu(menus, 'readings').current).toBe(true)
    const entries = menu(menus, 'readings').entries()
    expect(entries.map((entry) => [entry.kind, entry.id])).toEqual([['item', 'readings']])
    const queue = item(entries, 'Fila de leitura')
    expect(queue.current).toBe(true)
    queue.onActivate?.()
    expect(went).toEqual([queueRoute])
    // At a reading, the queue is still where the person is; its item is not the place on screen.
    const atReading = context({ ...queueRoute, path: ['reading', 'Redes.md'] })
    const there = buildMenus(NO_MENU_DATA, {
      ...atReading.ctx,
      moduleMenus: await moduleMenus('readings'),
    })
    expect(menu(there, 'readings').current).toBe(true)
    expect(item(menu(there, 'readings').entries(), 'Fila de leitura').current).toBe(false)
  })

  it('has one item to the queue until its menu arrives', () => {
    const { ctx, went } = context()
    const only = items(menu(buildMenus(NO_MENU_DATA, ctx), 'readings').entries())
    expect(only.map((entry) => entry.label)).toEqual(['Leituras'])
    only[0]?.onActivate?.()
    expect(went).toEqual([{ name: 'module', module: 'readings', path: [], query: '' }])
  })
})

/** The menus of every installed module that has one, as the bar has them once they arrived. */
async function installedMenus(): Promise<ReadonlyMap<string, ModuleMenu<unknown, unknown>>> {
  const ids = getModules()
    .modules.filter((definition) => definition.menu !== undefined)
    .map((definition) => definition.id)
  return moduleMenus(...ids)
}

describe('menu bar: Questões', () => {
  it('leads to the bank, the current place while the bank or a topic is shown', async () => {
    const { ctx, went } = context(parseHash('#/questions'))
    const menus = buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: await installedMenus() })
    expect(menu(menus, 'questions').current).toBe(true)
    const entries = menu(menus, 'questions').entries()
    expect(entries.map((entry) => [entry.kind, entry.id])).toEqual([['item', 'questions']])
    const bank = item(entries, 'Todos os temas')
    expect(bank.current).toBe(true)
    bank.onActivate?.()
    expect(went.map(routeHref)).toEqual(['#/questions'])
    // In a topic, Questões is still where the person is; the bank's item is not the place.
    const atTopic = context(parseHash('#/questions/tema/questions/Redes.md'))
    const there = buildMenus(NO_MENU_DATA, { ...atTopic.ctx, moduleMenus: await installedMenus() })
    expect(menu(there, 'questions').current).toBe(true)
    expect(item(menu(there, 'questions').entries(), 'Todos os temas').current).toBe(false)
  })
})

/** What the blog's menu lists: its labels with their counts, and its latest published posts. */
interface BlogFacts {
  labels: { label: string; count: number }[]
  recent: { path: string; title: string }[]
}

/** The bar on `hash`, its blog's facts read (or, with null, not yet). */
async function blogMenu(hash: string, facts: BlogFacts | null) {
  const { ctx, went } = context(parseHash(hash))
  const menus = buildMenus(NO_MENU_DATA, {
    ...ctx,
    moduleMenus: await installedMenus(),
    ...(facts === null ? {} : { moduleMenuData: new Map([['blog', facts]]) }),
  })
  return { blog: menu(menus, 'blog'), went }
}

const shape = (entries: readonly MenuBarEntry[]) =>
  entries.map((entry) => [entry.kind, entry.id, entry.kind === 'separator' ? '' : entry.label])

describe('menu bar: Blog', () => {
  it('says it is reading until the blog’s facts arrive', async () => {
    const { blog } = await blogMenu('#/', null)
    expect(blog.label).toBe('Blog')
    expect(blog.current).toBe(false)
    const entries = blog.entries()
    expect(shape(entries)).toEqual([['item', 'blog-loading', 'Lendo…']])
    expect(items(entries)[0]?.disabled).toBe(true)
  })

  it('says when there is no label and no published post yet', async () => {
    const { blog, went } = await blogMenu('#/blog', { labels: [], recent: [] })
    expect(blog.current).toBe(true)
    const entries = blog.entries()
    expect(shape(entries)).toEqual([
      ['item', 'blog-labels', 'Marcadores'],
      ['separator', 'blog-sep', ''],
      ['heading', 'blog-recent', 'Recentes'],
      ['item', 'blog-none', 'Nenhum post publicado ainda'],
    ])
    const labels = item(entries, 'Marcadores')
    // A submenu, never the place on screen itself, though it leads to the blog's home.
    expect(labels.current).toBe(false)
    expect(shape(labels.children?.() ?? [])).toEqual([
      ['item', 'blog-labels-none', 'Nenhum marcador ainda'],
    ])
    expect(item(entries, 'Nenhum post publicado ainda').disabled).toBe(true)
    labels.onActivate?.()
    expect(went.map(routeHref)).toEqual(['#/blog'])
  })

  it('lists the labels with their counts, cut with "Ver todos", and the latest posts', async () => {
    const labels = Array.from({ length: MENU_CAP + 1 }, (_, n) => ({
      label: `marcador ${String(n + 1).padStart(2, '0')}`,
      count: n + 1,
    }))
    const { blog, went } = await blogMenu('#/blog/post/Rebase%20sem%20medo.md', {
      labels,
      recent: [
        { path: 'blog/Rebase sem medo.md', title: 'Rebase sem medo' },
        { path: 'blog/Antigos/2025-01-01.md', title: 'Um post antigo' },
      ],
    })
    // A post is the blog's place too.
    expect(blog.current).toBe(true)
    const entries = blog.entries()
    expect(shape(entries)).toEqual([
      ['item', 'blog-labels', 'Marcadores'],
      ['separator', 'blog-sep', ''],
      ['heading', 'blog-recent', 'Recentes'],
      ['item', 'post:blog/Rebase sem medo.md', 'Rebase sem medo'],
      ['item', 'post:blog/Antigos/2025-01-01.md', 'Um post antigo'],
    ])
    expect(item(entries, 'Rebase sem medo').current).toBe(true)
    expect(item(entries, 'Um post antigo').current).toBe(false)
    const children = item(entries, 'Marcadores').children?.() ?? []
    expect(shape(children)).toEqual([
      ...labels
        .slice(0, MENU_CAP)
        .map(({ label }) => ['item', `label:${label}`, label] as (string | undefined)[]),
      ['separator', 'blog-labels-sep-all', ''],
      ['item', 'blog-labels-all', 'Ver todos (13)…'],
    ])
    const first = item(children, 'marcador 01')
    expect([first.meta, first.name]).toEqual(['1', 'marcador 01, 1'])
    first.onActivate?.()
    item(children, 'Ver todos (13)…').onActivate?.()
    item(entries, 'Um post antigo').onActivate?.()
    expect(went.map(routeHref)).toEqual([
      '#/blog?marcador=marcador+01',
      '#/blog',
      '#/blog/post/Antigos/2025-01-01.md',
    ])
  })
})

describe('menu bar: a module’s area', () => {
  const sondaAt = (path: string[] = [], query = ''): Route => ({
    name: 'module',
    module: 'sonda',
    path,
    query,
  })

  it('stands in its group’s place and, until the module has a menu of its own, leads to it', () => {
    stopModules()
    stopModules = startModules([...APP_MODULES, probeModule])
    const { ctx, went } = context()
    const menus = buildMenus(NO_MENU_DATA, ctx)
    const ids = menus.map((entry) => entry.id)
    expect(ids.indexOf('sonda')).toBe(ids.indexOf('questions') + 1)
    const probe = menu(menus, 'sonda')
    expect(probe.label).toBe('Sonda')
    const only = items(probe.entries())
    expect(only.map((entry) => entry.label)).toEqual(['Sonda'])
    only[0]?.onActivate?.()
    expect(went).toEqual([sondaAt()])
  })

  it('lists what the module’s menu declares, the place on screen marked', async () => {
    stopModules()
    stopModules = startModules([...APP_MODULES, probeModule])
    const { ctx, went } = context(sondaAt(['item', 'exemplo']))
    const entries = menu(
      buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: await moduleMenus('sonda') }),
      'sonda',
    ).entries()
    expect(entries.map((entry) => entry.kind)).toEqual(['item', 'separator', 'item'])
    expect(items(entries).map((entry) => [entry.label, entry.current])).toEqual([
      ['Todas as sondas', false],
      ['Exemplo', true],
    ])
    items(entries)[0]?.onActivate?.()
    items(entries)[1]?.onActivate?.()
    expect(went).toEqual([sondaAt(), sondaAt(['item', 'exemplo'])])

    // The module learns where it is: on its list, the list is the place on screen.
    const atList = context(sondaAt())
    const listed = menu(
      buildMenus(NO_MENU_DATA, { ...atList.ctx, moduleMenus: await moduleMenus('sonda') }),
      'sonda',
    ).entries()
    expect(items(listed).map((entry) => entry.current)).toEqual([true, false])
  })

  it('gives the module what it read last, null before, and cuts a long list with "Ver todos"', () => {
    stopModules()
    stopModules = startModules([...APP_MODULES, probeModule])
    const seen: unknown[] = []
    const listing: ModuleMenu<ProbeLocation, string[]> = {
      entries: (context, names) => {
        seen.push(names)
        if (names === null) return [{ kind: 'heading', id: 'sonda-lendo', label: 'Lendo a sonda' }]
        return context.capped(
          'sonda-itens',
          names.map((name) => context.item(`sonda:${name}`, name, { item: name, tab: 'resumo' })),
          { item: null, tab: 'resumo' },
        )
      },
    }
    const sondaMenus = new Map<string, ModuleMenu<unknown, unknown>>([['sonda', listing]])
    const { ctx, went } = context(sondaAt(['item', 'n1']))

    const before = menu(
      buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: sondaMenus }),
      'sonda',
    ).entries()
    expect(before.map((entry) => entry.id)).toEqual(['sonda-lendo'])

    const names = Array.from({ length: MENU_CAP + 2 }, (_, n) => `n${String(n + 1)}`)
    const read = new Map<string, unknown>([['sonda', names]])
    const entries = menu(
      buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: sondaMenus, moduleMenuData: read }),
      'sonda',
    ).entries()
    expect(seen).toEqual([null, names])
    expect(entries.map((entry) => entry.id)).toEqual([
      ...names.slice(0, MENU_CAP).map((name) => `sonda:${name}`),
      'sonda-itens-sep-all',
      'sonda-itens-all',
    ])
    expect(item(entries, 'n1').current).toBe(true)
    item(entries, `Ver todos (${String(MENU_CAP + 2)})…`).onActivate?.()
    expect(went).toEqual([sondaAt()])

    // With few, the list as it is.
    const few = menu(
      buildMenus(NO_MENU_DATA, {
        ...ctx,
        moduleMenus: sondaMenus,
        moduleMenuData: new Map([['sonda', ['n1', 'n2']]]),
      }),
      'sonda',
    ).entries()
    expect(few.map((entry) => entry.id)).toEqual(['sonda:n1', 'sonda:n2'])
  })

  it('gives the module nothing of where it is when another area is on screen', () => {
    stopModules()
    stopModules = startModules([...APP_MODULES, probeModule])
    const seen: unknown[] = []
    const watching: ModuleMenu<unknown, unknown> = {
      entries: (context) => {
        seen.push(context.here)
        return []
      },
    }
    for (const route of [{ name: 'courses' } as Route, sondaAt(['item', 'B'], 'aba=detalhe')]) {
      const { ctx } = context(route)
      menu(
        buildMenus(NO_MENU_DATA, { ...ctx, moduleMenus: new Map([['sonda', watching]]) }),
        'sonda',
      ).entries()
    }
    expect(seen).toEqual([null, { item: 'B', tab: 'detalhe' }])
  })
})

describe('menu bar: Hoje', () => {
  it('Início, Tarefas and Revisão lead to their views, with counts', () => {
    const { ctx, went, daily } = context()
    const menus = buildMenus(data({ tasks: { today: 2, upcoming: 5, notes: 1 }, review: 4 }), ctx)
    const home = menu(menus, 'home').entries()
    item(home, 'Nota de hoje').onActivate?.()
    expect(daily()).toBe(1)
    expect(item(home, 'Início').current).toBe(true)
    const tasks = menu(menus, 'tasks').entries()
    expect(items(tasks).map((entry) => [entry.label, entry.meta])).toEqual([
      ['Hoje', '2'],
      ['Próximas', '5'],
      ['Por nota', '1'],
    ])
    expect(item(tasks, 'Por nota').name).toBe('Por nota, 1 nota com tarefas')
    item(tasks, 'Próximas').onActivate?.()
    const review = menu(menus, 'review').entries()
    expect(item(review, 'Revisar agora').meta).toBe('4')
    item(review, 'Revisar agora').onActivate?.()
    expect(went).toEqual([
      { name: 'tasks', view: 'proximas' },
      { name: 'review', start: true },
    ])
    const none = buildMenus(data({ review: 0 }), ctx)
    expect(items(menu(none, 'review').entries())[0]).toMatchObject({
      label: 'Nenhuma revisão pendente',
      disabled: true,
    })
  })
})

describe('menu bar: Notas', () => {
  it('lists the folders of "Minhas notas" two levels deep and the recent notes', () => {
    const tree = [
      { path: 'notes', kind: 'dir' as const, size: 0, mtime: 0 },
      { path: 'notes/estruturas', kind: 'dir' as const, size: 0, mtime: 0 },
      { path: 'notes/estruturas/arvores', kind: 'dir' as const, size: 0, mtime: 0 },
      { path: 'notes/estruturas/arvores/avl', kind: 'dir' as const, size: 0, mtime: 0 },
      { path: 'notes/estruturas/Heap.md', kind: 'file' as const, size: 1, mtime: 5 },
      { path: 'notes/Grafos.md', kind: 'file' as const, size: 1, mtime: 9 },
      { path: 'courses/c/course.md', kind: 'file' as const, size: 1, mtime: 99 },
      { path: 'daily/2026-12-01.md', kind: 'file' as const, size: 1, mtime: 7 },
    ]
    const notes = tree
      .filter((entry) => entry.path.endsWith('.md'))
      .map((entry) => ({
        path: entry.path,
        title: entry.path.slice(entry.path.lastIndexOf('/') + 1, -3),
        mtime: entry.mtime,
      }))
    const summary = notesSummary(tree, notes)
    expect(summary.folders).toEqual([
      { path: 'daily', name: 'Diário', children: [] },
      {
        path: 'notes/estruturas',
        name: 'estruturas',
        children: [{ path: 'notes/estruturas/arvores', name: 'arvores' }],
      },
    ])
    // A course's file is not one of "Minhas notas".
    expect(summary.recent.map((note) => note.title)).toEqual(['Grafos', '2026-12-01', 'Heap'])

    const { ctx, went, revealed } = context()
    const entries = menu(buildMenus(data({ notes: summary }), ctx), 'notes').entries()
    const folder = item(entries, 'estruturas')
    folder.onActivate?.()
    item(folder.children?.() ?? [], 'arvores').onActivate?.()
    item(entries, 'Grafos').onActivate?.()
    expect(revealed).toEqual(['notes/estruturas', 'notes/estruturas/arvores'])
    expect(went).toEqual([{ name: 'note', path: 'notes/Grafos.md' }])
    expect(item(entries, 'Diário').children).toBeUndefined()
    // A daily note is listed by its day in words, and still opens its file.
    expect(
      items(entries)
        .slice(-3)
        .map((entry) => entry.label),
    ).toEqual(['Grafos', 'Ontem, terça-feira, 1 de dezembro', 'Heap'])
    item(entries, 'Ontem, terça-feira, 1 de dezembro').onActivate?.()
    expect(went.at(-1)).toEqual({ name: 'note', path: 'daily/2026-12-01.md' })
  })
})

describe('menu bar: Cursos', () => {
  it('lists a few courses directly, each with its next lesson and lessons', () => {
    const { ctx, went } = context()
    const courses = [course('courses/a', 'A', ['Backend']), course('courses/b', 'B', undefined, 1)]
    const entries = menu(buildMenus(data({ courses }), ctx), 'courses').entries()
    expect(items(entries).map((entry) => [entry.label, entry.meta])).toEqual([
      ['A', '0/2'],
      ['B', '1/2'],
    ])
    const lessons = item(entries, 'B').children?.() ?? []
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
      { name: 'course', dir: 'courses/b' },
      { name: 'course', dir: 'courses/b', lesson: '01' },
    ])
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
    const entries = menu(buildMenus(data({ courses }), ctx), 'courses').entries()
    expect(items(entries).map((entry) => [entry.label, entry.meta])).toEqual([
      ['Backend', '4'],
      ['Frontend', '2'],
      ['Sem categoria', '1'],
    ])
    const backend = item(entries, 'Backend')
    const inBackend = backend.children?.() ?? []
    expect(inBackend.map((entry) => (entry.kind === 'separator' ? '—' : entry.label))).toEqual([
      'Go',
      'Python',
      '—',
      'SQL',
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
      { name: 'courses', category: 'Backend' },
      { name: 'courses', category: 'Backend/Python' },
      { name: 'course', dir: 'courses/api' },
      { name: 'course', dir: 'courses/api', lesson: '01' },
      { name: 'courses', category: '' },
    ])
  })

  it('cuts a long list and ends it with "Ver todos"', () => {
    const { ctx, went } = context()
    const courses = Array.from({ length: 30 }, (_, index) =>
      course(`courses/c${String(index)}`, `Curso ${String(index)}`),
    )
    const entries = menu(buildMenus(data({ courses }), ctx), 'courses').entries()
    expect(items(entries)).toHaveLength(MENU_CAP + 1)
    const all = item(entries, 'Ver todos (30)…')
    all.onActivate?.()
    expect(went).toEqual([{ name: 'courses' }])
  })

  it('reads a course of the index: progress, next lesson, its category', () => {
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
})

/** A problem as the index lists it. */
function indexedProblem(
  dir: string,
  topics: string[],
  difficulty?: 'easy' | 'hard',
  at?: string,
): IndexedProblem {
  return {
    path: `${dir}/problem.md`,
    dir,
    title: dir.slice(9),
    topics,
    patterns: [],
    solutions: [],
    size: 1,
    mtime: 1,
    issues: [],
    status: 'untried',
    attempts: 0,
    ...(difficulty === undefined ? {} : { difficulty }),
    ...(at === undefined ? {} : { lastAttemptAt: at }),
  }
}

/** The bar on `hash`, with what the index lists of the problems (or, with null, not read yet). */
async function problemsMenu(hash: string, problems: IndexedProblem[] | null) {
  const { ctx, went } = context(parseHash(hash))
  const summary = problems === null ? null : problemsSummary(problems)
  const menus = buildMenus(NO_MENU_DATA, {
    ...ctx,
    moduleMenus: await installedMenus(),
    ...(summary === null ? {} : { moduleMenuData: new Map([['problems', summary]]) }),
  })
  return { problems: menu(menus, 'problems'), went }
}

describe('menu bar: Problemas, its items with the index read and before', () => {
  it('says it is reading until the problems are read, and when there are none', async () => {
    const before = await problemsMenu('#/', null)
    expect(before.problems.label).toBe('Problemas')
    expect(shape(before.problems.entries())).toEqual([['item', 'problems-loading', 'Lendo…']])
    const none = await problemsMenu('#/problems', [])
    expect(none.problems.current).toBe(true)
    expect(shape(none.problems.entries())).toEqual([
      ['item', 'problems-none', 'Nenhum problema ainda'],
    ])
  })

  it('lists topics, difficulties and the recent problems, each going to its place', async () => {
    const { problems, went } = await problemsMenu('#/problems/b', [
      indexedProblem('problems/a', ['grafos'], 'easy', '2026-12-01T10:00:00Z'),
      indexedProblem('problems/b', ['Grafos', 'heap'], 'hard', '2026-12-02T10:00:00Z'),
      indexedProblem('problems/c', []),
    ])
    expect(problems.current).toBe(true)
    const entries = problems.entries()
    expect(shape(entries)).toEqual([
      ['item', 'problems-topics', 'Por tópico'],
      ['item', 'problems-difficulty', 'Por dificuldade'],
      ['separator', 'problems-sep', ''],
      ['heading', 'problems-recent', 'Recentes'],
      ['item', 'problem:problems/b', 'b'],
      ['item', 'problem:problems/a', 'a'],
      ['item', 'problem:problems/c', 'c'],
    ])
    expect(items(entries).map((entry) => entry.current)).toEqual([false, false, true, false, false])
    const topics = item(entries, 'Por tópico').children?.() ?? []
    expect(shape(topics)).toEqual([
      ['item', 'topic:grafos', 'grafos'],
      ['item', 'topic:heap', 'heap'],
    ])
    const difficulty = item(entries, 'Por dificuldade').children?.() ?? []
    expect(shape(difficulty)).toEqual([
      ['item', 'difficulty:easy', 'Fácil'],
      ['item', 'difficulty:medium', 'Médio'],
      ['item', 'difficulty:hard', 'Difícil'],
    ])
    for (const entry of [...items(entries), ...items(topics), ...items(difficulty)]) {
      entry.onActivate?.()
    }
    expect(went.map(routeHref)).toEqual([
      '#/problems',
      '#/problems',
      '#/problems/b',
      '#/problems/a',
      '#/problems/c',
      '#/problems?topico=grafos',
      '#/problems?topico=heap',
      '#/problems?dificuldade=easy',
      '#/problems?dificuldade=medium',
      '#/problems?dificuldade=hard',
    ])
  })

  it('says so when no problem has a topic, and cuts a long list of topics', async () => {
    const plain = await problemsMenu('#/', [indexedProblem('problems/a', [])])
    const none = item(plain.problems.entries(), 'Por tópico').children?.() ?? []
    expect(shape(none)).toEqual([['item', 'problems-topics-none', 'Nenhum problema com tópico']])
    const many = Array.from({ length: MENU_CAP + 2 }, (_, n) =>
      indexedProblem(`problems/p${String(n)}`, [`t${String(n).padStart(2, '0')}`]),
    )
    const long = await problemsMenu('#/', many)
    const topics = item(long.problems.entries(), 'Por tópico').children?.() ?? []
    expect(shape(topics.slice(MENU_CAP))).toEqual([
      ['separator', 'problems-topics-sep-all', ''],
      ['item', 'problems-topics-all', `Ver todos (${String(MENU_CAP + 2)})…`],
    ])
  })
})

/** What the Roadmaps menu lists of each roadmap, as read from the index. */
interface TrackLine {
  path: string
  title: string
  done: number
  total: number
}

/** The Roadmaps menu with these roadmaps read (null: not read yet), and where its items went. */
async function tracksMenu(hash: string, tracks: TrackLine[] | null) {
  const { ctx, went } = context(parseHash(hash))
  const menus = buildMenus(NO_MENU_DATA, {
    ...ctx,
    moduleMenus: await installedMenus(),
    ...(tracks === null ? {} : { moduleMenuData: new Map([['tracks', tracks]]) }),
  })
  return { tracks: menu(menus, 'tracks'), went }
}

describe('menu bar: Roadmaps, its items with the index read and before', () => {
  it('says it is reading until the roadmaps are read, and when there are none', async () => {
    const before = await tracksMenu('#/', null)
    expect(before.tracks.label).toBe('Roadmaps')
    expect(before.tracks.current).toBe(false)
    expect(shape(before.tracks.entries())).toEqual([['item', 'tracks-loading', 'Lendo…']])
    expect(items(before.tracks.entries())[0]?.disabled).toBe(true)
    const none = await tracksMenu('#/tracks', [])
    expect(none.tracks.current).toBe(true)
    expect(shape(none.tracks.entries())).toEqual([['item', 'tracks-none', 'Nenhum roadmap ainda']])
  })

  it('lists each roadmap with its blocks done, going to its map', async () => {
    const { tracks, went } = await tracksMenu('#/tracks/Sub/B%201.md', [
      { path: 'tracks/A.md', title: 'Algoritmos', done: 1, total: 4 },
      { path: 'tracks/Sub/B 1.md', title: 'Banco de dados', done: 0, total: 2 },
      { path: 'tracks/Vazio.md', title: 'Vazio', done: 0, total: 0 },
    ])
    expect(tracks.current).toBe(true)
    const entries = tracks.entries()
    expect(shape(entries)).toEqual([
      ['item', 'track:tracks/A.md', 'Algoritmos'],
      ['item', 'track:tracks/Sub/B 1.md', 'Banco de dados'],
      ['item', 'track:tracks/Vazio.md', 'Vazio'],
    ])
    expect(items(entries).map((entry) => [entry.meta, entry.name, entry.current])).toEqual([
      ['1/4', 'Algoritmos, 1 de 4', false],
      ['0/2', 'Banco de dados, 0 de 2', true],
      // Without blocks, no count and no spoken count.
      [undefined, undefined, false],
    ])
    for (const entry of items(entries)) entry.onActivate?.()
    expect(went.map(routeHref)).toEqual([
      '#/tracks/A.md',
      '#/tracks/Sub/B%201.md',
      '#/tracks/Vazio.md',
    ])
  })

  it('cuts a long list with "Ver todos", which goes to the list', async () => {
    const many = Array.from({ length: MENU_CAP + 3 }, (_, n) => ({
      path: `tracks/r${String(n).padStart(2, '0')}.md`,
      title: `R${String(n)}`,
      done: 0,
      total: 1,
    }))
    const { tracks, went } = await tracksMenu('#/', many)
    const entries = tracks.entries()
    expect(entries).toHaveLength(MENU_CAP + 2)
    expect(shape(entries.slice(MENU_CAP))).toEqual([
      ['separator', 'tracks-sep-all', ''],
      ['item', 'tracks-all', `Ver todos (${String(MENU_CAP + 3)})…`],
    ])
    item(entries, `Ver todos (${String(MENU_CAP + 3)})…`).onActivate?.()
    tracks.onActivate()
    expect(went.map(routeHref)).toEqual(['#/tracks', '#/tracks'])
  })
})

describe('menu bar: Problemas, Flashcards, Roadmaps, Configurações', () => {
  it('Problemas by topic, by difficulty and the recent ones', async () => {
    const { problems, went } = await problemsMenu('#/', [
      indexedProblem('problems/a', ['grafos'], 'easy', '2026-12-01T10:00:00Z'),
      indexedProblem('problems/b', ['Grafos', 'heap'], 'hard', '2026-12-02T10:00:00Z'),
      indexedProblem('problems/c', []),
    ])
    const entries = problems.entries()
    const topics = item(entries, 'Por tópico').children?.() ?? []
    expect(items(topics).map((entry) => [entry.label, entry.meta])).toEqual([
      ['grafos', '2'],
      ['heap', '1'],
    ])
    const difficulty = item(entries, 'Por dificuldade').children?.() ?? []
    expect(items(difficulty).map((entry) => [entry.label, entry.meta])).toEqual([
      ['Fácil', '1'],
      ['Médio', '0'],
      ['Difícil', '1'],
    ])
    item(topics, 'heap').onActivate?.()
    item(difficulty, 'Difícil').onActivate?.()
    item(entries, 'Por tópico').onActivate?.()
    expect(
      items(entries)
        .slice(2)
        .map((entry) => entry.label),
    ).toEqual(['b', 'a', 'c'])
    expect(went.map(routeHref)).toEqual([
      '#/problems?topico=heap',
      '#/problems?dificuldade=hard',
      '#/problems',
    ])
  })

  it('Flashcards by category, then packs with what is due', () => {
    const { ctx, went } = context()
    const decks = {
      name: '',
      path: 'flashcards',
      decks: 3,
      children: [
        {
          name: 'Programação',
          path: 'flashcards/Programação',
          decks: 2,
          children: [
            {
              name: 'Python',
              path: 'flashcards/Programação/Python',
              decks: 2,
              children: [],
              packs: [
                { dir: 'flashcards/Programação/Python/Básico', title: 'Python básico', due: 3 },
                { dir: 'flashcards/Programação/Python/Avançado', title: 'Avançado', due: 0 },
              ],
            },
          ],
          packs: [],
        },
        { name: 'Vazia', path: 'flashcards/Vazia', decks: 0, children: [], packs: [] },
      ],
      packs: [{ dir: 'flashcards/Solto', title: 'Solto', due: 0 }],
    }
    const entries = menu(buildMenus(data({ decks }), ctx), 'decks').entries()
    expect(entries.map((entry) => (entry.kind === 'separator' ? '—' : entry.label))).toEqual([
      'Programação',
      '—',
      'Solto',
    ])
    const python = item(item(entries, 'Programação').children?.() ?? [], 'Python')
    const packs = python.children?.() ?? []
    expect(items(packs).map((entry) => [entry.label, entry.meta, entry.name])).toEqual([
      ['Python básico', '3', 'Python básico, 3 cartões para hoje'],
      ['Avançado', undefined, undefined],
    ])
    python.onActivate?.()
    item(packs, 'Python básico').onActivate?.()
    expect(went).toEqual([
      { name: 'decks', category: 'flashcards/Programação/Python' },
      { name: 'deck', dir: 'flashcards/Programação/Python/Básico' },
    ])
  })

  it('Roadmaps and the sections of Configurações', async () => {
    const { ctx, went } = context({ name: 'settings', section: 'dados' })
    const menus = buildMenus(NO_MENU_DATA, {
      ...ctx,
      moduleMenus: await installedMenus(),
      moduleMenuData: new Map([
        ['tracks', [{ path: 'tracks/T.md', title: 'T', done: 1, total: 4 }]],
      ]),
    })
    item(menu(menus, 'tracks').entries(), 'T').onActivate?.()
    const settings = menu(menus, 'settings').entries()
    expect(items(settings).map((entry) => entry.label)).toEqual([
      'Aparência',
      'Acessibilidade',
      'Revisão',
      'Música',
      'Dados',
      'Sobre',
    ])
    expect(item(settings, 'Dados').current).toBe(true)
    expect(went.map(routeHref)).toEqual(['#/tracks/T.md'])
  })
})

describe('menu bar: reading', () => {
  it('reads again only the areas a change touches', () => {
    expect([...areasTouched(['courses/x/course.md'])].sort()).toEqual([
      'courses',
      'review',
      'tasks',
    ])
    expect([...areasTouched(['notes/a.md', 'flashcards/p/deck.md'])].sort()).toEqual([
      'decks',
      'notes',
      'review',
      'tasks',
    ])
    expect(areasTouched(['']).size).toBe(5)
    expect(areasTouched([]).size).toBe(5)
    // The blog's, Problemas' and Roadmaps' folders are their modules' menus' to read (see module-menus.ts).
    expect([...areasTouched(['blog/Post.md'])].sort()).toEqual(['review', 'tasks'])
    expect([...areasTouched(['problems/x/problem.md'])].sort()).toEqual(['review', 'tasks'])
    expect([...areasTouched(['tracks/T.md'])].sort()).toEqual(['review', 'tasks'])
  })

  it('builds and opens every menu of a large vault in a few milliseconds', () => {
    const many = 2000
    const tree = Array.from({ length: many }, (_, index) => ({
      path: `notes/area ${String(index % 40)}/sub ${String(index % 7)}/Nota ${String(index)}.md`,
      kind: 'file' as const,
      size: 1,
      mtime: index,
    }))
    const notes = notesSummary(
      tree,
      tree.map((entry) => ({ path: entry.path, title: entry.path, mtime: entry.mtime })),
    )
    const courses = Array.from({ length: 300 }, (_, index) =>
      course(`courses/c${String(index)}`, `Curso ${String(index)}`, [
        `Área ${String(index % 9)}`,
        `Tema ${String(index % 5)}`,
      ]),
    )
    const { ctx } = context()
    const started = performance.now()
    const menus = buildMenus(data({ notes, courses }), ctx)
    // Opening every menu and every submenu, as far as they go.
    const open = (entries: readonly MenuBarEntry[]): number =>
      items(entries).reduce((sum, entry) => sum + 1 + open(entry.children?.() ?? []), 0)
    const opened = menus.reduce((sum, entry) => sum + open(entry.entries()), 0)
    const ms = performance.now() - started
    expect(opened).toBeGreaterThan(100)
    expect(notes.folders).toHaveLength(40)
    expect(ms).toBeLessThan(250)
  })
})
