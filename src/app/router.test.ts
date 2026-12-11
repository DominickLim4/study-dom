import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installModules, type Place } from '@/kernel'
import { APP_MODULES, RESERVED_NAMES, startModules } from './modules'
import {
  appNavigation,
  parseHash,
  placeOfRoute,
  routeForFile,
  routeHref,
  routeOfPlace,
  type Route,
} from './router'
import { areaOf } from './shell/nav-model'
import { probeModule } from './testing/probe-module'

const readings = (path: readonly string[] = []): Route => ({
  name: 'module',
  module: 'readings',
  path,
  query: '',
})

const questions = (path: readonly string[] = []): Route => ({
  name: 'module',
  module: 'questions',
  path,
  query: '',
})

/** Problemas' route (a module): the list, filtered by the query, or a problem by its folder. */
const problems = (path: readonly string[] = [], query = ''): Route => ({
  name: 'module',
  module: 'problems',
  path,
  query,
})

/** Roadmaps' route (a module): the list, or a roadmap by its note's path below tracks/. */
const tracks = (path: readonly string[] = []): Route => ({
  name: 'module',
  module: 'tracks',
  path,
  query: '',
})

describe('hash routes', () => {
  // The app as it starts: its modules installed (Leituras is one).
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('reads Início and each settings section', () => {
    expect(parseHash('')).toEqual({ name: 'home' })
    expect(parseHash('#/')).toEqual({ name: 'home' })
    expect(parseHash('#/configuracoes/dados')).toEqual({ name: 'settings', section: 'dados' })
    expect(parseHash('#/configuracoes/sobre/')).toEqual({ name: 'settings', section: 'sobre' })
  })

  it('opens the first settings section for the settings path alone', () => {
    expect(parseHash('#/configuracoes')).toEqual({ name: 'settings', section: 'aparencia' })
  })

  it('falls back to Início for anything unknown', () => {
    expect(parseHash('#/notas')).toEqual({ name: 'home' })
    expect(parseHash('#/configuracoes/contas')).toEqual({ name: 'home' })
    expect(parseHash('#/configuracoes/%E0%A4%A')).toEqual({ name: 'home' })
  })

  it('reads the notes area, its list of recent notes and each note', () => {
    expect(parseHash('#/notes')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes/')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes?recentes')).toEqual({ name: 'notes', resume: false })
    expect(parseHash('#/notes/notes/Grafos.md')).toEqual({ name: 'note', path: 'notes/Grafos.md' })
  })

  it('reads note paths with spaces, accents, percent signs and other scripts', () => {
    expect(parseHash('#/notes/notes/%C3%81rvore%20AVL.md')).toEqual({
      name: 'note',
      path: 'notes/Árvore AVL.md',
    })
    expect(parseHash('#/notes/estudos/100%25%20%C3%BAtil.md')).toEqual({
      name: 'note',
      path: 'estudos/100% útil.md',
    })
    // Unicode is normalized to NFC, as every vault path is.
    expect(parseHash('#/notes/A%CC%81rvore.md')).toEqual({ name: 'note', path: 'Árvore.md' })
    expect(parseHash('#/notes/%E5%B9%B3%E8%A1%A1.md')).toEqual({ name: 'note', path: '平衡.md' })
  })

  it('sends anything that is not a note path to the notes area', () => {
    expect(parseHash('#/notes/..%2Fsegredo.md')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes/a/../b.md')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes/%E0%A4%A.md')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes/attachments/foto.png')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/notes/a:b.md')).toEqual({ name: 'notes', resume: true })
  })

  it('reads the trash and files that are not notes', () => {
    expect(parseHash('#/notes?lixeira')).toEqual({ name: 'trash' })
    expect(parseHash('#/arquivos/attachments/foto%201.png')).toEqual({
      name: 'file',
      path: 'attachments/foto 1.png',
    })
    // A note reached through the files path is still a note.
    expect(parseHash('#/arquivos/notes/a.md')).toEqual({ name: 'note', path: 'notes/a.md' })
    expect(parseHash('#/arquivos/..%2Fx.png')).toEqual({ name: 'notes', resume: true })
    expect(parseHash('#/arquivos/')).toEqual({ name: 'notes', resume: true })
  })

  it('reads drawings, through their own path or the files path', () => {
    expect(parseHash('#/desenhos/drawings/Fluxo%20BFS.excalidraw')).toEqual({
      name: 'drawing',
      path: 'drawings/Fluxo BFS.excalidraw',
    })
    expect(parseHash('#/arquivos/drawings/a.EXCALIDRAW')).toEqual({
      name: 'drawing',
      path: 'drawings/a.EXCALIDRAW',
    })
    // Another file under the drawings path is shown as the file it is.
    expect(parseHash('#/desenhos/attachments/a.png')).toEqual({
      name: 'file',
      path: 'attachments/a.png',
    })
    expect(parseHash('#/desenhos/..%2Fx.excalidraw')).toEqual({ name: 'notes', resume: true })
    expect(routeForFile('notes/a.md')).toEqual({ name: 'note', path: 'notes/a.md' })
  })

  it('writes the links it reads', () => {
    const routes: Route[] = [
      { name: 'home' },
      { name: 'settings', section: 'aparencia' },
      { name: 'settings', section: 'dados' },
      { name: 'settings', section: 'sobre' },
      { name: 'notes', resume: true },
      { name: 'notes', resume: false },
      { name: 'note', path: 'notes/Grafos.md' },
      { name: 'note', path: 'notes/estudos/Árvore AVL (conflito 2026-12-01 2210).md' },
      { name: 'note', path: "notes/C++ & Rust: 100% {útil}'s ~ 'x'.md".replace(':', ' ') },
      { name: 'note', path: 'Sem pasta.md' },
      { name: 'trash' },
      { name: 'file', path: 'attachments/diagrama de camadas.png' },
      { name: 'file', path: 'anexos/Árvore.PDF' },
      { name: 'drawing', path: 'drawings/Busca em largura.excalidraw' },
      problems(),
      problems([], 'topico=Grafos+%26+%C3%A1rvores'),
      problems([], 'dificuldade=hard'),
      problems([], 'topico=heap&dificuldade=easy'),
      problems(['Two Sum']),
      problems(['Árvore & grafo (2)']),
      questions(),
      questions(['tema', 'questions', 'Informática', 'Redes & IP (2).md']),
      questions(['tema', 'courses', 'Go', 'm1', 'aula.md']),
      { name: 'courses' },
      { name: 'courses', category: 'Backend/Python' },
      { name: 'courses', category: 'Ciência de dados' },
      { name: 'courses', category: '' },
      { name: 'course', dir: 'courses/Grafos em Python' },
      { name: 'course', dir: 'courses/Grafos em Python', lesson: '01-introdução' },
      { name: 'course', dir: 'courses/py', lesson: 'aulas/02 laços' },
      { name: 'review', start: false },
      tracks(),
      tracks(['Grafos do zero.md']),
      tracks(['sub', 'Árvores.md']),
      { name: 'review', start: true },
      { name: 'study' },
      readings(),
      readings(['reading', 'Redes de computadores.md']),
      readings(['notes', 'sub', 'Artigo (2).md']),
      { name: 'health' },
      { name: 'decks', category: 'flashcards' },
      { name: 'decks', category: 'flashcards/Programação/Python' },
      { name: 'deck', dir: 'flashcards/Programação/Python/Flashcards de Python' },
      { name: 'deck', dir: 'flashcards/Solto' },
    ]
    for (const route of routes) expect(parseHash(routeHref(route))).toEqual(route)
    expect(routeHref({ name: 'settings', section: 'dados' })).toBe('#/configuracoes/dados')
    expect(routeHref({ name: 'study' })).toBe('#/estudar')
    expect(parseHash('#/estudar/')).toEqual({ name: 'study' })
    // Leituras, a module, keeps the addresses it had as a route of the app.
    expect(routeHref(readings())).toBe('#/leituras')
    expect(parseHash('#/leituras')).toEqual(readings())
    expect(parseHash('#/leituras/')).toEqual(readings())
    expect(routeHref(readings(['reading', 'A b.md']))).toBe('#/leituras/reading/A%20b.md')
    expect(parseHash('#/leituras/reading/A%20b.md')).toEqual(readings(['reading', 'A b.md']))
    expect(parseHash('#/leituras/reading%2FA%20b.md')).toEqual(readings(['reading', 'A b.md']))
    // Only a note can be a reading: anything else is the queue itself, in its own address.
    expect(parseHash('#/leituras/reading/foto.png')).toEqual(readings())
    expect(parseHash('#/leituras/..%2F..%2Fx.md')).toEqual(readings())
    expect(routeHref(parseHash('#/leituras/..%2F..%2Fx.md'))).toBe('#/leituras')
    expect(parseHash('#/leituras/%E0%A4%A.md')).toEqual(readings())
    expect(routeHref({ name: 'health' })).toBe('#/saude')
    expect(parseHash('#/saude/')).toEqual({ name: 'health' })
    expect(routeHref({ name: 'note', path: 'notes/Árvore AVL.md' })).toBe(
      '#/notes/notes/%C3%81rvore%20AVL.md',
    )
  })

  it('reads problem routes, falling back to the list', () => {
    expect(parseHash('#/problems')).toEqual(problems())
    expect(parseHash('#/problems/')).toEqual(problems())
    expect(parseHash('#/problems/Two%20Sum')).toEqual(problems(['Two Sum']))
    expect(parseHash('#/problems/a%2Fb')).toEqual(problems())
    expect(parseHash('#/problems/..')).toEqual(problems())
    expect(parseHash('#/problems/%E0%A4%A')).toEqual(problems())
    expect(routeHref(problems(['Two Sum']))).toBe('#/problems/Two%20Sum')
  })

  it('keeps the three addresses of Problemas; one it does not read shows the list', () => {
    const shown = (hash: string) => routeHref(parseHash(hash))
    expect(shown('#/problems')).toBe('#/problems')
    expect(shown('#/problems/')).toBe('#/problems')
    expect(shown('#/problems?topico=grafos&dificuldade=easy')).toBe(
      '#/problems?topico=grafos&dificuldade=easy',
    )
    expect(shown('#/problems?dificuldade=medium&topico=grafos')).toBe(
      '#/problems?topico=grafos&dificuldade=medium',
    )
    expect(shown('#/problems?topico=%20Grafos%20%20e%20%C3%A1rvores%20')).toBe(
      '#/problems?topico=Grafos+e+%C3%A1rvores',
    )
    expect(shown('#/problems?dificuldade=impossivel&topico=%20%20')).toBe('#/problems')
    expect(shown(`#/problems?topico=${'x'.repeat(101)}`)).toBe('#/problems')
    expect(shown(`#/problems?topico=${'x'.repeat(100)}`)).toBe(
      `#/problems?topico=${'x'.repeat(100)}`,
    )
    expect(shown('#/problems/Two%20Sum')).toBe('#/problems/Two%20Sum')
    expect(shown('#/problems/Two%20Sum/')).toBe('#/problems/Two%20Sum')
    expect(shown('#/problems/%C3%81rvore%20%26%20grafo%20(2)')).toBe(
      '#/problems/%C3%81rvore%20%26%20grafo%20(2)',
    )
    for (const hash of [
      '#/problems/a%2Fb',
      '#/problems/..',
      '#/problems/.',
      '#/problems/%E0%A4%A',
      '#/problems/a/b',
    ]) {
      expect(shown(hash)).toBe('#/problems')
    }
    expect(shown('#/problemsx')).toBe('#/')
    for (const hash of ['#/problems', '#/problems?dificuldade=hard', '#/problems/Two%20Sum']) {
      expect(areaOf(parseHash(hash))).toBe('problems')
    }
  })

  it('reads question routes, falling back to the bank', () => {
    expect(parseHash('#/questions/')).toEqual(questions())
    expect(routeHref(questions(['tema', 'questions', 'A b.md']))).toBe(
      '#/questions/tema/questions/A%20b.md',
    )
    // Only a note can be a topic, and never a path out of the vault.
    expect(parseHash('#/questions/tema/questions/foto.png')).toEqual(questions())
    expect(parseHash('#/questions/tema/..%2Fx.md')).toEqual(questions())
    expect(parseHash('#/questions/tema/questions/../x.md')).toEqual(questions())
  })

  it('reads course routes, falling back to the list', () => {
    expect(parseHash('#/courses')).toEqual({ name: 'courses' })
    expect(parseHash('#/courses/')).toEqual({ name: 'courses' })
    expect(parseHash('#/courses/grafos')).toEqual({ name: 'course', dir: 'courses/grafos' })
    expect(parseHash('#/courses/a%2Fb')).toEqual({ name: 'courses' })
    expect(parseHash('#/courses/..')).toEqual({ name: 'courses' })
    expect(routeHref({ name: 'course', dir: 'courses/Heaps 2' })).toBe('#/courses/Heaps%202')
  })

  it('reads a lesson on its course’s screen, its slashes and spaces encoded', () => {
    expect(routeHref({ name: 'course', dir: 'courses/py', lesson: 'aulas/02 laços' })).toBe(
      '#/courses/py/aulas%2F02%20la%C3%A7os',
    )
    expect(parseHash('#/courses/py/01-intro')).toEqual({
      name: 'course',
      dir: 'courses/py',
      lesson: '01-intro',
    })
    expect(parseHash('#/courses/py/01-intro/')).toEqual({
      name: 'course',
      dir: 'courses/py',
      lesson: '01-intro',
    })
    // Undecodable, blank or huge: the course's presentation.
    expect(parseHash('#/courses/py/%E0%A4%A')).toEqual({ name: 'course', dir: 'courses/py' })
    expect(parseHash('#/courses/py/%20')).toEqual({ name: 'course', dir: 'courses/py' })
    expect(parseHash(`#/courses/py/${'a'.repeat(301)}`)).toEqual({
      name: 'course',
      dir: 'courses/py',
    })
    expect(parseHash('#/courses/../x')).toEqual({ name: 'courses' })
  })

  it('reads a course opened at a module, and drops an empty or huge one', () => {
    const route = { name: 'course', dir: 'courses/Py 3', module: 'Funções & mais' } as const
    expect(routeHref(route)).toBe('#/courses/Py%203?modulo=Fun%C3%A7%C3%B5es+%26+mais')
    expect(parseHash(routeHref(route))).toEqual(route)
    expect(parseHash('#/courses/py/?modulo=%20Base%20')).toEqual({
      name: 'course',
      dir: 'courses/py',
      module: 'Base',
    })
    expect(parseHash('#/courses/py?modulo=')).toEqual({ name: 'course', dir: 'courses/py' })
    expect(parseHash('#/courses/py?outro=1')).toEqual({ name: 'course', dir: 'courses/py' })
    expect(parseHash(`#/courses/py?modulo=${'a'.repeat(301)}`)).toEqual({
      name: 'course',
      dir: 'courses/py',
    })
  })

  it('keeps the course screen’s write mode in the address, and reads old addresses as reading', () => {
    const lesson = { name: 'course', dir: 'courses/py', lesson: '01-intro', write: true } as const
    expect(routeHref(lesson)).toBe('#/courses/py/01-intro?escrever')
    expect(parseHash(routeHref(lesson))).toEqual(lesson)
    const overview = { name: 'course', dir: 'courses/Py 3', write: true } as const
    expect(parseHash(routeHref(overview))).toEqual(overview)
    const atModule = { name: 'course', dir: 'courses/py', module: 'Base', write: true } as const
    expect(parseHash(routeHref(atModule))).toEqual(atModule)
    // Reading is the default: no flag in the address, none in the route.
    expect(parseHash('#/courses/py/01-intro')).toEqual({
      name: 'course',
      dir: 'courses/py',
      lesson: '01-intro',
    })
    expect(routeHref({ name: 'course', dir: 'courses/py', write: false })).toBe('#/courses/py')
    expect(parseHash('#/courses/py?escrever=0&modulo=Base')).toEqual({
      name: 'course',
      dir: 'courses/py',
      module: 'Base',
      write: true,
    })
  })

  it('reads a course category, and the courses without one', () => {
    expect(routeHref({ name: 'courses', category: 'Backend/Python' })).toBe(
      '#/courses?categoria=Backend%2FPython',
    )
    expect(parseHash('#/courses?categoria=Backend/Python')).toEqual({
      name: 'courses',
      category: 'Backend/Python',
    })
    expect(parseHash('#/courses?categoria=%20Backend%20/%20Python%20')).toEqual({
      name: 'courses',
      category: 'Backend/Python',
    })
    expect(parseHash('#/courses?sem-categoria')).toEqual({ name: 'courses', category: '' })
    for (const wrong of ['?categoria=', '?categoria=a//b', '?outra=1', '?categoria=%E0%A4']) {
      expect(parseHash(`#/courses${wrong}`), wrong).toEqual({ name: 'courses' })
    }
  })

  it('reads the filters of the problems list, leaving out what is not one', () => {
    expect(routeHref(problems([], 'topico=grafos&dificuldade=easy'))).toBe(
      '#/problems?topico=grafos&dificuldade=easy',
    )
    expect(parseHash('#/problems?dificuldade=impossivel&topico=%20%20')).toEqual(problems())
    expect(parseHash(`#/problems?topico=${'x'.repeat(101)}`)).toEqual(problems())
    expect(parseHash('#/problems?dificuldade=medium')).toEqual(problems([], 'dificuldade=medium'))
  })

  it('reads flashcard routes, falling back to the collection', () => {
    expect(parseHash('#/flashcards')).toEqual({ name: 'decks', category: 'flashcards' })
    expect(parseHash('#/flashcards/')).toEqual({ name: 'decks', category: 'flashcards' })
    expect(parseHash('#/flashcards/c/Idiomas/')).toEqual({
      name: 'decks',
      category: 'flashcards/Idiomas',
    })
    expect(parseHash('#/flashcards/c/..')).toEqual({ name: 'decks', category: 'flashcards' })
    expect(parseHash('#/flashcards/p/../notes/x')).toEqual({
      name: 'decks',
      category: 'flashcards',
    })
    expect(parseHash('#/flashcards/p/%E0%A4%A')).toEqual({ name: 'decks', category: 'flashcards' })
    expect(routeHref({ name: 'deck', dir: 'flashcards/Idiomas/Verbos irregulares' })).toBe(
      '#/flashcards/p/Idiomas/Verbos%20irregulares',
    )
  })

  it('reads Perfil and writes it back', () => {
    expect(parseHash('#/perfil')).toEqual({ name: 'profile' })
    expect(parseHash('#/perfil/')).toEqual({ name: 'profile' })
    expect(routeHref({ name: 'profile' })).toBe('#/perfil')
  })
})

describe('Blog, at the addresses it has always had', () => {
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('reads each address as before and writes it back the same way', () => {
    const long = 'x'.repeat(61)
    // An address someone saved, and the address the app shows for it.
    const cases: readonly [string, string][] = [
      ['#/blog', '#/blog'],
      ['#/blog/', '#/blog'],
      ['#/blog?marcador=Rust%20%26%20C&pagina=2', '#/blog?marcador=Rust+%26+C&pagina=2'],
      ['#/blog?mes=2026-12', '#/blog?mes=2026-12'],
      // Always in this order, the first page left out.
      [
        '#/blog?pagina=3&mes=2026-12&marcador=estudo',
        '#/blog?marcador=estudo&mes=2026-12&pagina=3',
      ],
      ['#/blog?pagina=1', '#/blog'],
      ['#/blog?marcador=%20estudo%20', '#/blog?marcador=estudo'],
      // What is not a label, a month or a page is left out.
      [`#/blog?marcador=${long}`, '#/blog'],
      ['#/blog?mes=2026-13&pagina=0', '#/blog'],
      ['#/blog?pagina=abc', '#/blog'],
      ['#/blog?pagina=10001', '#/blog'],
      // A post: its note below blog/.
      ['#/blog/post/2026-12-02%202.md', '#/blog/post/2026-12-02%202.md'],
      ['#/blog/post/Antigos/2025-01-01.md', '#/blog/post/Antigos/2025-01-01.md'],
      ['#/blog/post/Antigos%2F2025-01-01.md', '#/blog/post/Antigos/2025-01-01.md'],
      [
        '#/blog/post/Inform%C3%A1tica%20%26%20C%20(2).md',
        '#/blog/post/Inform%C3%A1tica%20%26%20C%20(2).md',
      ],
      // Only a note of blog/ is a post: the home otherwise.
      ['#/blog/post/', '#/blog'],
      ['#/blog/post/x.png', '#/blog'],
      ['#/blog/post/../notes/x.md', '#/blog'],
      ['#/blog/post/..%2F..%2Fx.md', '#/blog'],
      ['#/blog/post/%E0%A4%A.md', '#/blog'],
    ]
    for (const [saved, shown] of cases) {
      const route = parseHash(saved)
      expect(routeHref(route), saved).toBe(shown)
      expect(areaOf(route), saved).toBe('blog')
      expect(parseHash(shown)).toEqual(route)
    }
  })
})

describe('Roadmaps, at the addresses it has always had', () => {
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('reads each address as before and writes it back the same way', () => {
    // An address someone saved, and the address the app shows for it.
    const cases: readonly [string, string][] = [
      ['#/tracks', '#/tracks'],
      ['#/tracks/', '#/tracks'],
      // A roadmap: its note below tracks/, in subfolders, each segment encoded.
      ['#/tracks/Grafos%20do%20zero.md', '#/tracks/Grafos%20do%20zero.md'],
      ['#/tracks/sub/%C3%81rvores.md', '#/tracks/sub/%C3%81rvores.md'],
      ['#/tracks/sub%2F%C3%81rvores.md', '#/tracks/sub/%C3%81rvores.md'],
      ['#/tracks/a/b/Redes%20%26%20IP%20(2).md', '#/tracks/a/b/Redes%20%26%20IP%20(2).md'],
      ['#/tracks/Antiga.MD', '#/tracks/Antiga.MD'],
      // Only a note below tracks/ is a roadmap: the list otherwise.
      ['#/tracks/foto.png', '#/tracks'],
      ['#/tracks/sub', '#/tracks'],
      ['#/tracks/../notes/x.md', '#/tracks'],
      ['#/tracks/..%2F..%2Fx.md', '#/tracks'],
      ['#/tracks/a//b.md', '#/tracks'],
      ['#/tracks/%E0%A4%A.md', '#/tracks'],
    ]
    for (const [saved, shown] of cases) {
      const route = parseHash(saved)
      expect(routeHref(route), saved).toBe(shown)
      expect(areaOf(route), saved).toBe('tracks')
      expect(parseHash(shown)).toEqual(route)
    }
    // A roadmap's note decomposed (NFD) is the same roadmap.
    expect(routeHref(parseHash('#/tracks/A%CC%81rvores.md'))).toBe('#/tracks/%C3%81rvores.md')
    expect(routeHref(parseHash('#/tracksx'))).toBe('#/')
  })

  it('reads the addresses it did not read before as the list or the roadmap they name', () => {
    // The part after '?' and a slash at the end are set apart before the address is read.
    expect(routeHref(parseHash('#/tracks?x'))).toBe('#/tracks')
    expect(routeHref(parseHash('#/tracks/a.md/'))).toBe('#/tracks/a.md')
    expect(routeHref(parseHash('#/tracks/a.md?x'))).toBe('#/tracks/a.md')
  })
})

describe('Tarefas, at the addresses it has always had', () => {
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules()
  })
  afterEach(() => {
    stop()
  })

  it('reads each address as before and writes it back the same way', () => {
    // An address someone saved, and the address the app shows for it ('#/tasks' alone stands for
    // the view used last on this device, which the screen puts in its place).
    const cases: readonly [string, string][] = [
      ['#/tasks', '#/tasks'],
      ['#/tasks/', '#/tasks'],
      ['#/tasks//', '#/tasks'],
      ['#/tasks/hoje', '#/tasks/hoje'],
      ['#/tasks/proximas', '#/tasks/proximas'],
      ['#/tasks/por-nota', '#/tasks/por-nota'],
      ['#/tasks/hoje/', '#/tasks/hoje'],
      ['#/tasks/por%2Dnota', '#/tasks/por-nota'],
      // Anything that is not one of the views is the view used last.
      ['#/tasks/ontem', '#/tasks'],
      ['#/tasks/Hoje', '#/tasks'],
      ['#/tasks/hoje/x', '#/tasks'],
      ['#/tasks/%20hoje', '#/tasks'],
    ]
    for (const [saved, shown] of cases) {
      const route = parseHash(saved)
      expect(routeHref(route), saved).toBe(shown)
      expect(areaOf(route), saved).toBe('tasks')
      expect(parseHash(shown)).toEqual(route)
    }
    expect(routeHref(parseHash('#/tasksx'))).toBe('#/')
  })
})

describe('module routes', () => {
  let undo: () => void = () => undefined
  beforeEach(() => {
    undo = installModules([probeModule], RESERVED_NAMES)
  })
  afterEach(() => {
    undo()
  })

  const list: Route = { name: 'module', module: 'sonda', path: [], query: '' }

  it('reads a module’s place, its path and the part after "?", and writes it back', () => {
    expect(parseHash('#/sonda')).toEqual(list)
    expect(parseHash('#/sonda/item/A%20b%2Fc?aba=detalhe')).toEqual({
      name: 'module',
      module: 'sonda',
      path: ['item', 'A b/c'],
      query: 'aba=detalhe',
    })
    const routes: Route[] = [
      list,
      { name: 'module', module: 'sonda', path: [], query: 'aba=detalhe' },
      { name: 'module', module: 'sonda', path: ['item', 'B'], query: '' },
      { name: 'module', module: 'sonda', path: ['item', 'Árvore & grafo 100%?'], query: '' },
      { name: 'module', module: 'sonda', path: ['item', 'A b/c'], query: 'aba=detalhe' },
    ]
    for (const route of routes) expect(parseHash(routeHref(route))).toEqual(route)
    expect(
      routeHref({ name: 'module', module: 'sonda', path: ['item', 'A b/c'], query: 'aba=detalhe' }),
    ).toBe('#/sonda/item/A%20b%2Fc?aba=detalhe')
  })

  it('gives the module’s default place for what it does not understand, in the right form', () => {
    for (const hash of [
      '#/sonda/',
      '#/sonda/..%2F..%2Fx.md',
      '#/sonda/item',
      '#/sonda/item/%20B',
      '#/sonda/item/B/C',
      '#/sonda/item/%E0%A4%A',
      '#/sonda?aba=outra',
      '#/sonda/?',
    ]) {
      expect(parseHash(hash)).toEqual(list)
      expect(routeHref(parseHash(hash))).toBe('#/sonda')
    }
    // What the module keeps of the address is written back as it writes it.
    expect(routeHref(parseHash('#/sonda/item/B/?outra=1&aba=detalhe'))).toBe(
      '#/sonda/item/B?aba=detalhe',
    )
  })

  it('sends a segment no module has to Início', () => {
    for (const hash of ['#/sondas', '#/Sonda', '#/sonda-x/item/B', '#/desconhecido?aba=detalhe']) {
      expect(parseHash(hash)).toEqual({ name: 'home' })
    }
  })

  it('leaves the app’s own routes as they were', () => {
    expect(parseHash('#/estudar')).toEqual({ name: 'study' })
    expect(parseHash('#/notes/notes/a.md')).toEqual({ name: 'note', path: 'notes/a.md' })
    expect(parseHash('#/perfil')).toEqual({ name: 'profile' })
    expect(parseHash('#/')).toEqual({ name: 'home' })
  })
})

describe('module routes with no module installed', () => {
  it('reads a module’s address as Início, as any unknown one', () => {
    expect(parseHash('#/sonda')).toEqual({ name: 'home' })
    expect(parseHash('#/sonda/item/B?aba=detalhe')).toEqual({ name: 'home' })
  })

  it('writes a route of a module that is gone as Início’s address', () => {
    expect(routeHref({ name: 'module', module: 'sonda', path: ['item', 'B'], query: '' })).toBe(
      '#/',
    )
  })
})

describe('places', () => {
  let undo: () => void = () => undefined
  beforeEach(() => {
    undo = installModules([probeModule], RESERVED_NAMES)
  })
  afterEach(() => {
    undo()
  })

  it('shows Início, a note and a file where the app shows them', () => {
    expect(routeOfPlace({ name: 'home' })).toEqual({ name: 'home' })
    expect(routeOfPlace({ name: 'note', path: 'notes/Grafos.md' })).toEqual({
      name: 'note',
      path: 'notes/Grafos.md',
    })
    expect(routeOfPlace({ name: 'file', path: 'attachments/a b.png' })).toEqual({
      name: 'file',
      path: 'attachments/a b.png',
    })
    // A file is shown as its kind is: a drawing in Excalidraw, a note in the editor.
    expect(routeOfPlace({ name: 'file', path: 'drawings/Fluxo.excalidraw' })).toEqual({
      name: 'drawing',
      path: 'drawings/Fluxo.excalidraw',
    })
    expect(routeOfPlace({ name: 'file', path: 'notes/a.md' })).toEqual({
      name: 'note',
      path: 'notes/a.md',
    })
  })

  it('shows a module’s place in the form the module writes it', () => {
    expect(routeOfPlace({ name: 'module', module: 'sonda' })).toEqual({
      name: 'module',
      module: 'sonda',
      path: [],
      query: '',
    })
    expect(
      routeOfPlace({ name: 'module', module: 'sonda', path: ['item', 'B'], query: 'aba=detalhe' }),
    ).toEqual({ name: 'module', module: 'sonda', path: ['item', 'B'], query: 'aba=detalhe' })
    expect(
      routeOfPlace({ name: 'module', module: 'sonda', path: ['nada'], query: 'aba=x' }),
    ).toEqual({ name: 'module', module: 'sonda', path: [], query: '' })
    expect(routeOfPlace({ name: 'module', module: 'desconhecido' })).toEqual({ name: 'home' })
  })

  it('gives the place of a route that is one, and nothing for the app’s other screens', () => {
    expect(placeOfRoute({ name: 'home' })).toEqual({ name: 'home' })
    expect(placeOfRoute({ name: 'note', path: 'notes/a.md' })).toEqual({
      name: 'note',
      path: 'notes/a.md',
    })
    expect(placeOfRoute({ name: 'file', path: 'a.png' })).toEqual({ name: 'file', path: 'a.png' })
    expect(placeOfRoute({ name: 'drawing', path: 'drawings/a.excalidraw' })).toEqual({
      name: 'file',
      path: 'drawings/a.excalidraw',
    })
    expect(
      placeOfRoute({ name: 'module', module: 'sonda', path: ['item', 'B'], query: '' }),
    ).toEqual({ name: 'module', module: 'sonda', path: ['item', 'B'], query: '' })
    expect(placeOfRoute({ name: 'study' })).toBeNull()
    expect(placeOfRoute({ name: 'settings', section: 'dados' })).toBeNull()
  })

  it('shows a lesson in its course, and gives the lesson of a course route that has one', () => {
    const lesson: Place = {
      name: 'lesson',
      course: 'courses/Grafos em Python',
      lesson: '01 introdução',
    }
    const route: Route = {
      name: 'course',
      dir: 'courses/Grafos em Python',
      lesson: '01 introdução',
    }
    expect(routeOfPlace(lesson)).toEqual(route)
    expect(placeOfRoute(route)).toEqual(lesson)
    // Both ways, and through the address.
    expect(placeOfRoute(routeOfPlace(lesson))).toEqual(lesson)
    expect(placeOfRoute(parseHash(appNavigation.href(lesson)))).toEqual(lesson)
    expect(appNavigation.href(lesson)).toBe(
      '#/courses/Grafos%20em%20Python/01%20introdu%C3%A7%C3%A3o',
    )
    // A course without a lesson is not a place.
    expect(placeOfRoute({ name: 'course', dir: 'courses/Grafos em Python' })).toBeNull()
  })

  it('shows a course on its screen, at a section of its outline when one is named', () => {
    const course: Place = { name: 'course', course: 'courses/Grafos em Python' }
    const section: Place = {
      name: 'course',
      course: 'courses/Grafos em Python',
      module: 'Funções & laços',
    }
    expect(routeOfPlace(course)).toEqual({ name: 'course', dir: 'courses/Grafos em Python' })
    expect(routeOfPlace(section)).toEqual({
      name: 'course',
      dir: 'courses/Grafos em Python',
      module: 'Funções & laços',
    })
    expect(appNavigation.href(course)).toBe('#/courses/Grafos%20em%20Python')
    expect(appNavigation.href(section)).toBe(
      '#/courses/Grafos%20em%20Python?modulo=Fun%C3%A7%C3%B5es+%26+la%C3%A7os',
    )
    // The address reads back as the same screen.
    expect(parseHash(appNavigation.href(section))).toEqual(routeOfPlace(section))
    // A course without a lesson is still not a place the focused pane is said to show.
    expect(placeOfRoute(routeOfPlace(course))).toBeNull()
    expect(placeOfRoute(routeOfPlace(section))).toBeNull()
  })

  it('gives each place the address of the route that shows it', () => {
    expect(appNavigation.href({ name: 'home' })).toBe('#/')
    expect(appNavigation.href({ name: 'note', path: 'notes/Árvore AVL.md' })).toBe(
      '#/notes/notes/%C3%81rvore%20AVL.md',
    )
    expect(appNavigation.href({ name: 'file', path: 'attachments/a.png' })).toBe(
      '#/arquivos/attachments/a.png',
    )
    expect(
      appNavigation.href({ name: 'module', module: 'sonda', path: ['item', 'B'], query: '' }),
    ).toBe('#/sonda/item/B')
  })
})

describe('the place of an item of the vault', () => {
  // The app's modules (Questões keeps questions/ without saying how it shows a file of it) and the
  // probe, which keeps sonda/ and shows a note there as one of its items.
  let stop: () => void = () => undefined
  beforeEach(() => {
    stop = startModules([...APP_MODULES, probeModule])
  })
  afterEach(() => {
    stop()
  })

  const item = (path: string): Place => ({ name: 'item', path })

  it('is the place of the module that keeps its top folder, as the module shows it', () => {
    expect(routeOfPlace(item('sonda/Exemplo.md'))).toEqual({
      name: 'module',
      module: 'sonda',
      path: ['item', 'Exemplo'],
      query: '',
    })
    expect(appNavigation.href(item('Sonda/Exemplo.md'))).toBe('#/sonda/item/Exemplo')
  })

  it('is the file as the app shows its kind when the module does not show it', () => {
    // The module says it does not show this file.
    expect(routeOfPlace(item('sonda/foto.png'))).toEqual(routeForFile('sonda/foto.png'))
    expect(routeOfPlace(item('sonda/a/b.md'))).toEqual({ name: 'note', path: 'sonda/a/b.md' })
    // The module keeps the folder but does not say how it shows a file.
    expect(routeOfPlace(item('questions/Redes.md'))).toEqual({
      name: 'note',
      path: 'questions/Redes.md',
    })
    // No module keeps the folder; or the file is at the top.
    expect(routeOfPlace(item('notes/Grafos.md'))).toEqual({ name: 'note', path: 'notes/Grafos.md' })
    expect(routeOfPlace(item('Desenho.excalidraw'))).toEqual({
      name: 'drawing',
      path: 'Desenho.excalidraw',
    })
  })
})
