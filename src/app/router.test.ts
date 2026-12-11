import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installModules, type Place } from '@/kernel'
import { RESERVED_NAMES, startModules } from './modules'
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

  it('reads Tarefas, with and without a view', () => {
    expect(parseHash('#/tasks')).toEqual({ name: 'tasks', view: null })
    expect(parseHash('#/tasks/')).toEqual({ name: 'tasks', view: null })
    expect(parseHash('#/tasks/hoje')).toEqual({ name: 'tasks', view: 'hoje' })
    expect(parseHash('#/tasks/proximas')).toEqual({ name: 'tasks', view: 'proximas' })
    expect(parseHash('#/tasks/por-nota')).toEqual({ name: 'tasks', view: 'por-nota' })
    expect(parseHash('#/tasks/ontem')).toEqual({ name: 'tasks', view: null })
    expect(routeHref({ name: 'tasks', view: null })).toBe('#/tasks')
    expect(routeHref({ name: 'tasks', view: 'por-nota' })).toBe('#/tasks/por-nota')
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
      { name: 'problems' },
      { name: 'problems', topic: 'Grafos & árvores' },
      { name: 'problems', difficulty: 'hard' },
      { name: 'problems', topic: 'heap', difficulty: 'easy' },
      { name: 'problem', dir: 'problems/Two Sum' },
      { name: 'problem', dir: 'problems/Árvore & grafo (2)' },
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
      { name: 'tracks' },
      { name: 'track', path: 'tracks/Grafos do zero.md' },
      { name: 'track', path: 'tracks/sub/Árvores.md' },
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
    expect(parseHash('#/problems')).toEqual({ name: 'problems' })
    expect(parseHash('#/problems/')).toEqual({ name: 'problems' })
    expect(parseHash('#/problems/Two%20Sum')).toEqual({ name: 'problem', dir: 'problems/Two Sum' })
    expect(parseHash('#/problems/a%2Fb')).toEqual({ name: 'problems' })
    expect(parseHash('#/problems/..')).toEqual({ name: 'problems' })
    expect(parseHash('#/problems/%E0%A4%A')).toEqual({ name: 'problems' })
    expect(routeHref({ name: 'problem', dir: 'problems/Two Sum' })).toBe('#/problems/Two%20Sum')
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
    expect(routeHref({ name: 'problems', topic: 'grafos', difficulty: 'easy' })).toBe(
      '#/problems?topico=grafos&dificuldade=easy',
    )
    expect(parseHash('#/problems?dificuldade=impossivel&topico=%20%20')).toEqual({
      name: 'problems',
    })
    expect(parseHash(`#/problems?topico=${'x'.repeat(101)}`)).toEqual({ name: 'problems' })
    expect(parseHash('#/problems?dificuldade=medium')).toEqual({
      name: 'problems',
      difficulty: 'medium',
    })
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

  it('reads blog routes: filters, pages and posts, falling back to the home', () => {
    const home = { name: 'blog', label: null, month: null, page: 1 }
    expect(parseHash('#/blog')).toEqual(home)
    expect(parseHash('#/blog/')).toEqual(home)
    expect(parseHash('#/blog?marcador=Rust%20%26%20C&pagina=2')).toEqual({
      ...home,
      label: 'Rust & C',
      page: 2,
    })
    expect(parseHash('#/blog?mes=2026-12')).toEqual({ ...home, month: '2026-12' })
    expect(parseHash('#/blog?mes=2026-13&pagina=0')).toEqual(home)
    expect(parseHash('#/blog?pagina=abc')).toEqual(home)
    expect(parseHash('#/blog/post/2026-12-02%202.md')).toEqual({
      name: 'post',
      path: 'blog/2026-12-02 2.md',
    })
    expect(parseHash('#/blog/post/../notes/x.md')).toEqual(home)
    expect(parseHash('#/blog/post/x.png')).toEqual(home)
    for (const route of [
      { name: 'blog', label: 'Rust & C', month: '2026-12', page: 3 },
      { name: 'post', path: 'blog/Antigos/2025-01-01.md' },
    ] as const) {
      expect(parseHash(routeHref(route))).toEqual(route)
    }
    expect(routeHref(home as Route)).toBe('#/blog')
  })
})

describe('Questões, at the addresses it has always had', () => {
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
      ['#/questions', '#/questions'],
      ['#/questions/', '#/questions'],
      [
        '#/questions/tema/questions/Direito%20Penal.md',
        '#/questions/tema/questions/Direito%20Penal.md',
      ],
      [
        '#/questions/tema/questions/Inform%C3%A1tica/Redes%20%26%20IP%20(2).md',
        '#/questions/tema/questions/Inform%C3%A1tica/Redes%20%26%20IP%20(2).md',
      ],
      ['#/questions/tema/questions%2FA%20b.md', '#/questions/tema/questions/A%20b.md'],
      // A lesson of a course with questions is a topic too.
      ['#/questions/tema/courses/Go/m1/aula.md', '#/questions/tema/courses/Go/m1/aula.md'],
      // Only a note can be a topic, and never a path out of the vault: the bank.
      ['#/questions/tema/', '#/questions'],
      ['#/questions/tema/questions/foto.png', '#/questions'],
      ['#/questions/tema/..%2Fx.md', '#/questions'],
      ['#/questions/tema/questions/../../x.md', '#/questions'],
      ['#/questions/tema/%E0%A4%A.md', '#/questions'],
    ]
    for (const [saved, shown] of cases) {
      const route = parseHash(saved)
      expect(routeHref(route), saved).toBe(shown)
      expect(areaOf(route), saved).toBe('questions')
      expect(parseHash(shown)).toEqual(route)
    }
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
    expect(parseHash('#/tasks/hoje')).toEqual({ name: 'tasks', view: 'hoje' })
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
