import { describe, expect, it } from 'vitest'
import { defineModule, moduleSlug, NAV_GROUP_IDS, type ModuleRoute } from './module'

type Queue = { view: 'queue' } | { view: 'reading'; path: string }

const route: ModuleRoute<Queue> = {
  location: {
    slug: 'leituras',
    parse: (path) =>
      path[0] === 'reading' && path[1] !== undefined
        ? { view: 'reading', path: path[1] }
        : { view: 'queue' },
    format: (location) => ({
      path: location.view === 'reading' ? ['reading', location.path] : [],
      query: '',
    }),
  },
  load: () => Promise.resolve({ Screen: () => null }),
  texts: { loading: 'Carregando…', loadFailed: 'Não carregou.' },
}

describe('defineModule', () => {
  it('gives back the definition as it was declared', () => {
    const definition = {
      id: 'readings',
      label: 'Leituras',
      route,
      commands: [{ id: 'readings.new', title: 'Nova leitura', run: () => undefined }],
    }

    expect(defineModule(definition)).toBe(definition)
  })

  it("checks the commands and the route against the module's one location type", () => {
    const seen: unknown[] = []
    defineModule({
      id: 'readings',
      label: 'Leituras',
      route,
      commands: [
        {
          id: 'readings.open',
          title: 'Abrir',
          run: (context) => {
            seen.push(context.here()?.view ?? null)
          },
        },
      ],
    })
    defineModule<Queue>({
      id: 'readings',
      label: 'Leituras',
      route,
      commands: [
        {
          id: 'readings.open',
          title: 'Abrir',
          // @ts-expect-error A command reads the module's own location, not another type.
          run: (context: { here: () => number | null }) => {
            seen.push(context.here())
          },
        },
      ],
    })
  })
})

describe('moduleSlug', () => {
  it('is the declared segment, the id without one, and null without a route', () => {
    const unnamed = {
      parse: () => ({ view: 'queue' }) as const,
      format: () => ({ path: [], query: '' }),
    }
    expect(moduleSlug(defineModule({ id: 'readings', label: 'Leituras', route }))).toBe('leituras')
    expect(
      moduleSlug(
        defineModule({ id: 'sonda', label: 'Sonda', route: { ...route, location: unnamed } }),
      ),
    ).toBe('sonda')
    expect(moduleSlug(defineModule({ id: 'quiet', label: 'Quieto' }))).toBeNull()
  })
})

describe('NAV_GROUP_IDS', () => {
  it('lists the groups in the order the navigation shows them', () => {
    expect(NAV_GROUP_IDS).toEqual(['today', 'library', 'practice', 'writing'])
  })
})
