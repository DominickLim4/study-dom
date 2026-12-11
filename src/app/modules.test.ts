import { afterEach, describe, expect, it } from 'vitest'
import {
  createModuleRegistry,
  defineModule,
  getModules,
  installModules,
  type AnyModule,
} from '@/kernel'
import { recentKeyOfRoute } from './commands/findables'
import { startingArea, tourIdFor, tourOf } from './guides/tours'
import { APP_MODULES, RESERVED_NAMES, startModules } from './modules'
import { parseHash, routeHref, type Route } from './router'
import {
  CORE_AREAS,
  areaLabel,
  areaOf,
  defaultNavLayout,
  hiddenAreaOf,
  hideArea,
  navLayoutOf,
} from './shell/nav-model'
import { probeModule } from './testing/probe-module'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function start(modules: readonly AnyModule[]): void {
  cleanups.push(startModules(modules))
}

function routed(id: string, slug: string): AnyModule {
  return defineModule<null>({
    id,
    label: id,
    route: {
      location: { slug, parse: () => null, format: () => ({ path: [], query: '' }) },
      load: () => Promise.reject(new Error('not loaded in these tests')),
      texts: { loading: '', loadFailed: '' },
    },
  })
}

const probe = (path: readonly string[] = [], query = ''): Route => ({
  name: 'module',
  module: 'sonda',
  path,
  query,
})

describe('the app’s modules', () => {
  it('start valid against what the app reserves', () => {
    expect(() => createModuleRegistry(APP_MODULES, RESERVED_NAMES)).not.toThrow()
  })

  it('install at start and leave again', () => {
    const undo = startModules([probeModule])

    expect(getModules().byId('sonda')).toBe(probeModule)
    undo()
    expect(getModules().byId('sonda')).toBeUndefined()
  })

  it('cannot take a URL segment of the app', () => {
    // Every reserved segment is one the app's own routes answer to (some need a path below).
    for (const slug of RESERVED_NAMES.slugs) {
      const answers = [`#/${slug}`, `#/${slug}/a.md`].map((hash) => parseHash(hash).name)
      expect(answers.some((name) => name !== 'home')).toBe(true)
      expect(() => createModuleRegistry([routed('outro', slug)], RESERVED_NAMES)).toThrow(
        /reserved/,
      )
    }
    expect(RESERVED_NAMES.slugs).toContain('configuracoes')
    // '/leituras' is Leituras' own now, and still nobody else's.
    expect(RESERVED_NAMES.slugs).not.toContain('leituras')
    expect(() =>
      createModuleRegistry([...APP_MODULES, routed('outro', 'leituras')], RESERVED_NAMES),
    ).toThrow(/used by another module/)
  })

  it('cannot take an area of the app, nor the id of one of its guides', () => {
    for (const area of CORE_AREAS) expect(RESERVED_NAMES.areas).toContain(area)
    expect(CORE_AREAS).toEqual(expect.arrayContaining(['home', 'blog', 'settings', 'profile']))
    expect(RESERVED_NAMES.areas).toContain('course')
    expect(() => createModuleRegistry([routed('courses', 'outra')], RESERVED_NAMES)).toThrow(/area/)
    expect(() => createModuleRegistry([routed('course', 'outra')], RESERVED_NAMES)).toThrow(/area/)
  })

  it('leave every id of a module to the registry, Leituras’ too', () => {
    expect(RESERVED_NAMES.areas).not.toContain('readings')
    expect([...RESERVED_NAMES.areas].sort()).toEqual([...new Set([...CORE_AREAS, 'course'])].sort())
    // Another module by that id is still refused next to the module that has it.
    expect(() =>
      createModuleRegistry([...APP_MODULES, routed('readings', 'outra')], RESERVED_NAMES),
    ).toThrow(/the id is used by another module/)
  })
})

describe('the shell on a module’s route', () => {
  it('puts the route in the module’s area, named by the module', () => {
    start([probeModule])

    expect(areaOf(probe())).toBe('sonda')
    expect(areaOf(probe(['item', 'B']))).toBe('sonda')
    expect(areaLabel(areaOf(probe()))).toBe('Sonda')
    // The app's own areas keep their names.
    expect(areaLabel(areaOf({ name: 'courses' }))).toBe('Cursos')
    // Its area hides like any other.
    expect(hiddenAreaOf(navLayoutOf(null), probe())).toBeNull()
    expect(hiddenAreaOf(navLayoutOf(hideArea(defaultNavLayout(), 'sonda')), probe())).toBe('sonda')
  })

  it('starts the module’s guide by itself only where the module says', () => {
    start([probeModule])

    expect(tourIdFor(probe(['item', 'B']))).toBe('sonda')
    expect(startingArea(probe())).toBe('sonda')
    expect(startingArea(probe([], 'aba=detalhe'))).toBe('sonda')
    expect(startingArea(probe(['item', 'B']))).toBeNull()
    expect(tourOf(tourIdFor(probe()))).toEqual({
      id: 'sonda',
      area: 'Sonda',
      steps: [
        { title: 'A sonda', text: 'Uma tela feita para os testes.', target: 'probe-heading' },
      ],
    })
  })

  it('starts a guide on the empty path when the module does not say, and none without one', () => {
    const quiet = defineModule<readonly string[]>({
      id: 'quieto',
      label: 'Quieto',
      route: {
        location: { parse: (path) => path, format: (path) => ({ path, query: '' }) },
        load: () => Promise.reject(new Error('not loaded in these tests')),
        texts: { loading: '', loadFailed: '' },
      },
    })
    const guided = defineModule<readonly string[]>({
      id: 'guiado',
      label: 'Guiado',
      route: {
        location: { parse: (path) => path, format: (path) => ({ path, query: '' }) },
        load: () => Promise.reject(new Error('not loaded in these tests')),
        texts: { loading: '', loadFailed: '' },
      },
      tour: { steps: [{ title: 'Um', text: 'Passo.', target: null }] },
    })
    start([quiet, guided])

    const at = (module: string, path: readonly string[]): Route => ({
      name: 'module',
      module,
      path,
      query: '',
    })
    expect(startingArea(at('guiado', []))).toBe('guiado')
    expect(startingArea(at('guiado', ['x']))).toBeNull()
    expect(startingArea(at('quieto', []))).toBeNull()
    // "?" on a screen without a guide shows a guide with nothing in it, which ends at once.
    expect(tourOf(tourIdFor(at('quieto', []))).steps).toEqual([])
  })

  it('starts Leituras’ guide on its queue, from what the module declares', () => {
    start(APP_MODULES)
    const at = (path: readonly string[]): Route => ({
      name: 'module',
      module: 'readings',
      path,
      query: '',
    })
    expect(startingArea(at([]))).toBe('readings')
    expect(tourIdFor(at([]))).toBe('readings')
    expect(tourOf('readings').steps.map((step) => step.target)).toEqual([
      'readings-shelves',
      'readings-new',
      null,
    ])
  })

  it('starts no guide for a module without one, even by the id of a former area of the app', () => {
    // A module by Leituras' id that declares no guide: the app has no guide of its own for it.
    const readings = defineModule<readonly string[]>({
      id: 'readings',
      label: 'Leituras',
      route: {
        location: {
          slug: 'leituras',
          parse: (path) => path,
          format: (path) => ({ path, query: '' }),
        },
        load: () => Promise.reject(new Error('not loaded in these tests')),
        texts: { loading: '', loadFailed: '' },
      },
    })
    cleanups.push(installModules([readings]))

    const queue: Route = { name: 'module', module: 'readings', path: [], query: '' }
    expect(startingArea(queue)).toBeNull()
    expect(tourOf(tourIdFor(queue))).toEqual({ id: 'readings', area: 'Leituras', steps: [] })
  })

  it('remembers among the recent ones what the module says, and nothing else', () => {
    start([probeModule])

    expect(recentKeyOfRoute(probe(['item', 'B']))).toBe('sonda:B')
    expect(recentKeyOfRoute(probe())).toBeNull()
  })

  it('treats a route of a module that is gone as Início’s', () => {
    const route = probe(['item', 'B'])

    expect(routeHref(route)).toBe('#/')
    expect(recentKeyOfRoute(route)).toBeNull()
    expect(startingArea(route)).toBeNull()
  })
})
