import { createElement, type ComponentType, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defineModule,
  type AnyModule,
  type ModuleDefinition,
  type ModuleMenu,
  type ScreenProps,
  type SettingsRowSpec,
} from './module'
import {
  createModuleRegistry,
  getModules,
  installModules,
  loadModuleMenu,
  loadModuleRoute,
  loadSettingsRow,
  subscribeModules,
  useModules,
} from './registry'

const NONE = { slugs: [], areas: [] }

function moduleOf(definition: ModuleDefinition<string>): AnyModule {
  return defineModule(definition)
}

const Screen: ComponentType<ScreenProps<string>> = () => null

function routed(id: string, slug?: string): AnyModule {
  return moduleOf({
    id,
    label: id,
    route: {
      location: {
        ...(slug === undefined ? {} : { slug }),
        parse: (path) => path.join('/'),
        format: (location) => ({ path: location === '' ? [] : location.split('/'), query: '' }),
      },
      load: () => Promise.resolve({ Screen }),
      texts: { loading: 'Carregando…', loadFailed: 'Não carregou.' },
    },
  })
}

function commanded(id: string, commandIds: readonly string[]): AnyModule {
  return moduleOf({
    id,
    label: id,
    commands: commandIds.map((commandId) => ({
      id: commandId,
      title: commandId,
      run: () => undefined,
    })),
  })
}

function navigated(id: string, group: 'today' | 'library', order: number): AnyModule {
  return moduleOf({ id, label: id, nav: { group, order, icon: () => null } })
}

describe('createModuleRegistry', () => {
  it('accepts the empty set', () => {
    const registry = createModuleRegistry([], NONE)

    expect(registry.modules).toEqual([])
    expect(registry.commands).toEqual([])
    expect(registry.byId('readings')).toBeUndefined()
    expect(registry.bySlug('leituras')).toBeUndefined()
  })

  it('keeps a valid set in the order given and finds a module by id and by URL segment', () => {
    const readings = moduleOf({
      id: 'readings',
      label: 'Leituras',
      route: {
        location: {
          slug: 'leituras',
          parse: () => 'queue',
          format: () => ({ path: [], query: '' }),
        },
        load: () => Promise.resolve({ Screen }),
        texts: { loading: 'Carregando…', loadFailed: 'Não carregou.' },
      },
      nav: { group: 'library', order: 50, icon: () => null },
      commands: [
        {
          id: 'nav.readings',
          title: 'Ir para Leituras',
          group: 'navigation',
          run: () => undefined,
        },
        { id: 'readings.new', title: 'Nova leitura', area: true, run: () => undefined },
      ],
      create: [{ command: 'readings.new', label: 'Leitura', section: 1, order: 10 }],
    })
    const probe = routed('probe-2')
    const quiet = commanded('quiet', ['quiet.run'])

    const registry = createModuleRegistry([quiet, readings, probe], {
      slugs: ['notes', 'configuracoes'],
      areas: ['home', 'notes'],
    })

    expect(registry.modules).toEqual([quiet, readings, probe])
    expect(registry.byId('readings')).toBe(readings)
    expect(registry.bySlug('leituras')).toBe(readings)
    expect(registry.bySlug('readings')).toBeUndefined()
    expect(registry.bySlug('probe-2')).toBe(probe)
    expect(registry.bySlug('quiet')).toBeUndefined()
    expect(registry.commands.map(({ module, command }) => [module.id, command.id])).toEqual([
      ['quiet', 'quiet.run'],
      ['readings', 'nav.readings'],
      ['readings', 'readings.new'],
    ])
  })

  it('refuses an id outside the area id rule', () => {
    for (const id of ['', 'Readings', '1st', 'a_b', 'a.b', '-a', `a${'b'.repeat(40)}`]) {
      expect(() => createModuleRegistry([commanded(id, [])], NONE)).toThrow(
        `module "${id}": the id must match ^[a-z][a-z0-9-]{0,39}$`,
      )
    }
    expect(() => createModuleRegistry([commanded(`a${'b'.repeat(39)}`, [])], NONE)).not.toThrow()
  })

  it('refuses a repeated id', () => {
    expect(() =>
      createModuleRegistry([commanded('blog', []), commanded('blog', [])], NONE),
    ).toThrow('module "blog": the id is used by another module')
  })

  it('refuses an id the shell already uses as an area', () => {
    expect(() =>
      createModuleRegistry([commanded('notes', [])], { slugs: [], areas: ['home', 'notes'] }),
    ).toThrow('module "notes": the id is already an area of the app')
  })

  it('refuses a URL segment outside the rule', () => {
    expect(() => createModuleRegistry([routed('readings', 'Leituras')], NONE)).toThrow(
      'module "readings": the URL segment "Leituras" must match ^[a-z][a-z0-9-]{0,39}$',
    )
  })

  it('refuses a URL segment another module uses, whether given or taken from the id', () => {
    expect(() =>
      createModuleRegistry([routed('readings', 'leituras'), routed('queue', 'leituras')], NONE),
    ).toThrow('module "queue": the URL segment "leituras" is used by another module')
    expect(() =>
      createModuleRegistry([routed('leituras'), routed('readings', 'leituras')], NONE),
    ).toThrow('module "readings": the URL segment "leituras" is used by another module')
  })

  it('refuses a URL segment the shell reserves, whether given or taken from the id', () => {
    const reserved = { slugs: ['notes', 'configuracoes'], areas: [] }
    expect(() => createModuleRegistry([routed('settings', 'configuracoes')], reserved)).toThrow(
      'module "settings": the URL segment "configuracoes" is reserved by the app',
    )
    expect(() => createModuleRegistry([routed('notes')], reserved)).toThrow(
      'module "notes": the URL segment "notes" is reserved by the app',
    )
  })

  it('does not hold a module without a route to the URL rules', () => {
    const reserved = { slugs: ['quiet'], areas: [] }
    expect(() => createModuleRegistry([commanded('quiet', [])], reserved)).not.toThrow()
  })

  it("refuses a command outside the module's namespace", () => {
    for (const commandId of ['blogs.open', 'blog', 'blog.', 'nav.blogs', 'nav.', 'open.blog']) {
      expect(() => createModuleRegistry([commanded('blog', [commandId])], NONE)).toThrow(
        `module "blog": the command "${commandId}" must be "blog.<name>" or "nav.blog"`,
      )
    }
    expect(() =>
      createModuleRegistry([commanded('blog', ['blog.open', 'blog.new.post', 'nav.blog'])], NONE),
    ).not.toThrow()
  })

  it('refuses a command id given twice, within a module or across modules', () => {
    expect(() =>
      createModuleRegistry([commanded('blog', ['blog.open', 'blog.open'])], NONE),
    ).toThrow('module "blog": the command "blog.open" is declared twice')
    // A module called "nav" would own "nav.blog" too.
    expect(() =>
      createModuleRegistry([commanded('blog', ['nav.blog']), commanded('nav', ['nav.blog'])], NONE),
    ).toThrow('module "nav": the command "nav.blog" is declared twice')
  })

  it("refuses a create entry that runs another module's command", () => {
    const blog = moduleOf({
      id: 'blog',
      label: 'Blog',
      commands: [{ id: 'blog.new', title: 'Novo post', run: () => undefined }],
    })
    const decks = moduleOf({
      id: 'decks',
      label: 'Flashcards',
      commands: [{ id: 'decks.new', title: 'Novo baralho', run: () => undefined }],
      create: [
        { command: 'decks.new', label: 'Baralho', section: 1, order: 10 },
        { command: 'blog.new', label: 'Post', section: 2, order: 20 },
      ],
    })

    expect(() => createModuleRegistry([blog, decks], NONE)).toThrow(
      'module "decks": the create entry "Post" runs "blog.new", which is not a command of this module',
    )
  })

  it('refuses two modules at the same order of the same group', () => {
    expect(() =>
      createModuleRegistry(
        [navigated('blog', 'library', 10), navigated('decks', 'library', 10)],
        NONE,
      ),
    ).toThrow('module "decks": the order 10 of the group "library" is taken by "blog"')
    expect(() =>
      createModuleRegistry(
        [navigated('blog', 'today', 10), navigated('decks', 'library', 10)],
        NONE,
      ),
    ).not.toThrow()
  })
})

describe('installed modules', () => {
  const uninstalls: (() => void)[] = []
  afterEach(() => {
    for (const uninstall of uninstalls.splice(0).reverse()) uninstall()
  })

  function install(definitions: readonly AnyModule[]) {
    const uninstall = installModules(definitions)
    uninstalls.push(uninstall)
    return uninstall
  }

  it('starts empty', () => {
    expect(getModules().modules).toEqual([])
  })

  it('replaces the registry in use until the returned function undoes it', () => {
    const blog = commanded('blog', [])
    const probe = routed('sonda')

    const uninstallBlog = install([blog])
    expect(getModules().modules).toEqual([blog])

    const uninstallProbe = install([blog, probe])
    expect(getModules().bySlug('sonda')).toBe(probe)

    uninstallProbe()
    expect(getModules().modules).toEqual([blog])
    uninstallBlog()
    expect(getModules().modules).toEqual([])
  })

  it('undoes an install that is not the latest without disturbing the latest', () => {
    const blog = commanded('blog', [])
    const probe = routed('sonda')

    const uninstallBlog = install([blog])
    const uninstallProbe = install([probe])
    uninstallBlog()
    uninstallBlog()
    expect(getModules().modules).toEqual([probe])

    uninstallProbe()
    expect(getModules().modules).toEqual([])
  })

  it('installs nothing when the set is invalid', () => {
    expect(() => installModules([commanded('blog', []), commanded('blog', [])])).toThrow(
      /used by another module/,
    )
    expect(getModules().modules).toEqual([])
  })

  it('checks the set against the names the app reserves', () => {
    expect(() => installModules([routed('notes')], { slugs: ['notes'], areas: [] })).toThrow(
      /reserved by the app/,
    )
  })

  it('keeps the same registry between changes and tells subscribers about each change', () => {
    const listener = vi.fn()
    const stop = subscribeModules(listener)

    expect(getModules()).toBe(getModules())
    const before = getModules()
    const uninstall = install([commanded('blog', [])])
    expect(getModules()).not.toBe(before)
    uninstall()
    uninstall()
    stop()
    install([commanded('decks', [])])

    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('gives components the registry in use', () => {
    function Ids() {
      return useModules()
        .modules.map((definition) => definition.id)
        .join(',')
    }

    expect(renderToString(createElement(Ids))).toBe('')
    install([commanded('blog', []), commanded('decks', [])])
    expect(renderToString(createElement(Ids))).toBe('blog,decks')
  })
})

describe('loadModuleRoute', () => {
  it('loads a module once and keeps the result', async () => {
    const load = vi.fn(() => Promise.resolve({ Screen }))
    const probe = moduleOf({
      id: 'sonda',
      label: 'Sonda',
      route: {
        location: { parse: () => '', format: () => ({ path: [], query: '' }) },
        load,
        texts: { loading: 'Carregando…', loadFailed: 'Não carregou.' },
      },
    })

    const first = loadModuleRoute(probe)
    expect(loadModuleRoute(probe)).toBe(first)
    expect((await first).Screen).toBe(Screen)
    expect(loadModuleRoute(probe)).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('forgets a failed load, so the next try loads again', async () => {
    const failure = new Error('offline')
    const load = vi
      .fn<() => Promise<{ Screen: ComponentType<ScreenProps<string>> }>>()
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockResolvedValue({ Screen })
    const probe = moduleOf({
      id: 'sonda',
      label: 'Sonda',
      route: {
        location: { parse: () => '', format: () => ({ path: [], query: '' }) },
        load,
        texts: { loading: 'Carregando…', loadFailed: 'Não carregou.' },
      },
    })

    await expect(loadModuleRoute(probe)).rejects.toBe(failure)
    await expect(loadModuleRoute(probe)).rejects.toBe(failure)
    expect((await loadModuleRoute(probe)).Screen).toBe(Screen)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('refuses a module without a route', async () => {
    await expect(loadModuleRoute(commanded('blog', []))).rejects.toThrow(
      'module "blog": it has no route to load',
    )
  })
})

const Row: ComponentType = () => null

function settingsRow(id: string, overrides: Partial<SettingsRowSpec> = {}): SettingsRowSpec {
  return {
    id,
    section: 'acessibilidade',
    order: 15,
    title: `Linha ${id}`,
    text: 'Uma linha de teste.',
    load: () => Promise.resolve({ Row }),
    ...overrides,
  }
}

function withSettings(id: string, rows: readonly SettingsRowSpec[]): AnyModule {
  return moduleOf({ id, label: id, settings: rows })
}

describe('settings rows in the registry', () => {
  it('has no rows for a set that declares none', () => {
    expect(createModuleRegistry([commanded('blog', [])], NONE).settings).toEqual([])
  })

  it('keeps the rows in the order of the module list, each module in its declared order', () => {
    const blog = withSettings('blog', [
      settingsRow('posts', { section: 'dados', order: 30 }),
      settingsRow('feed', { section: 'acessibilidade', order: 5 }),
    ])
    const quiet = commanded('quiet', [])
    const decks = withSettings('decks', [settingsRow('cards', { section: 'revisao', order: 10 })])

    const registry = createModuleRegistry([decks, quiet, blog], NONE)

    expect(registry.settings.map(({ module, row }) => [module.id, row.id])).toEqual([
      ['decks', 'cards'],
      ['blog', 'posts'],
      ['blog', 'feed'],
    ])
    expect(registry.settings[0]?.module).toBe(decks)
  })

  it('lets two modules use the same row id', () => {
    expect(() =>
      createModuleRegistry(
        [withSettings('blog', [settingsRow('feed')]), withSettings('decks', [settingsRow('feed')])],
        NONE,
      ),
    ).not.toThrow()
  })

  it('refuses a row id outside the rule', () => {
    for (const id of ['', 'Feed', '1st', 'a_b', 'a:b', '-a', `a${'b'.repeat(40)}`]) {
      expect(() => createModuleRegistry([withSettings('blog', [settingsRow(id)])], NONE)).toThrow(
        `module "blog": the settings row "${id}" must match ^[a-z][a-z0-9-]{0,39}$`,
      )
    }
  })

  it('refuses a row id given twice in the same module', () => {
    expect(() =>
      createModuleRegistry(
        [withSettings('blog', [settingsRow('feed'), settingsRow('feed', { section: 'dados' })])],
        NONE,
      ),
    ).toThrow('module "blog": the settings row "feed" is declared twice')
  })

  it('refuses a section the settings do not have', () => {
    const row = { ...settingsRow('feed'), section: 'conta' } as unknown as SettingsRowSpec
    expect(() => createModuleRegistry([withSettings('blog', [row])], NONE)).toThrow(
      'module "blog": the settings row "feed" is in "conta", which is not a section of the settings',
    )
  })

  it('refuses an order that is not a finite number', () => {
    for (const order of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '10']) {
      const row = { ...settingsRow('feed'), order } as unknown as SettingsRowSpec
      expect(() => createModuleRegistry([withSettings('blog', [row])], NONE)).toThrow(
        'module "blog": the settings row "feed" needs a finite order',
      )
    }
  })

  it('refuses an empty title or text', () => {
    for (const blank of ['', '   ']) {
      expect(() =>
        createModuleRegistry([withSettings('blog', [settingsRow('feed', { title: blank })])], NONE),
      ).toThrow('module "blog": the settings row "feed" needs a title and a text')
      expect(() =>
        createModuleRegistry([withSettings('blog', [settingsRow('feed', { text: blank })])], NONE),
      ).toThrow('module "blog": the settings row "feed" needs a title and a text')
    }
  })
})

describe('loadSettingsRow', () => {
  it('loads a row once and keeps the result', async () => {
    const load = vi.fn(() => Promise.resolve({ Row }))
    const registry = createModuleRegistry(
      [withSettings('sonda', [settingsRow('aviso', { load })])],
      NONE,
    )
    const entry = registry.settings[0]
    if (entry === undefined) throw new Error('the row is missing')

    const first = loadSettingsRow(entry)
    expect(loadSettingsRow(entry)).toBe(first)
    expect((await first).Row).toBe(Row)
    expect(loadSettingsRow(entry)).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('forgets a failed load, so the next try loads again', async () => {
    const failure = new Error('offline')
    const load = vi
      .fn<() => Promise<{ Row: ComponentType }>>()
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockResolvedValue({ Row })
    const registry = createModuleRegistry(
      [withSettings('sonda', [settingsRow('aviso', { load })])],
      NONE,
    )
    const entry = registry.settings[0]
    if (entry === undefined) throw new Error('the row is missing')

    await expect(loadSettingsRow(entry)).rejects.toBe(failure)
    await expect(loadSettingsRow(entry)).rejects.toBe(failure)
    expect((await loadSettingsRow(entry)).Row).toBe(Row)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('keeps one load per row', async () => {
    const first = vi.fn(() => Promise.resolve({ Row }))
    const second = vi.fn(() => Promise.resolve({ Row }))
    const registry = createModuleRegistry(
      [
        withSettings('sonda', [
          settingsRow('aviso', { load: first }),
          settingsRow('copia', { load: second }),
        ]),
      ],
      NONE,
    )
    const [a, b] = registry.settings
    if (a === undefined || b === undefined) throw new Error('the rows are missing')

    await loadSettingsRow(a)
    await loadSettingsRow(b)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('loadModuleMenu', () => {
  const menu: ModuleMenu<string> = { entries: () => [] }

  it('loads a module’s menu once and keeps it', async () => {
    const load = vi.fn(() => Promise.resolve({ menu }))
    const probe = moduleOf({ id: 'sonda', label: 'Sonda', menu: load })

    const first = loadModuleMenu(probe)
    expect(loadModuleMenu(probe)).toBe(first)
    expect(await first).toBe(menu)
    expect(loadModuleMenu(probe)).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('forgets a failed load, so the next try loads again', async () => {
    const failure = new Error('offline')
    const load = vi
      .fn<() => Promise<{ menu: ModuleMenu<string> }>>()
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockResolvedValue({ menu })
    const probe = moduleOf({ id: 'sonda', label: 'Sonda', menu: load })

    await expect(loadModuleMenu(probe)).rejects.toBe(failure)
    await expect(loadModuleMenu(probe)).rejects.toBe(failure)
    expect(await loadModuleMenu(probe)).toBe(menu)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('refuses a module without a menu', async () => {
    await expect(loadModuleMenu(moduleOf({ id: 'quieto', label: 'Quieto' }))).rejects.toThrow(
      /no menu/,
    )
  })
})

describe('providers in the registry', () => {
  const Provider: ComponentType<{ children: ReactNode }> = ({ children }) => children

  function provided(id: string, needs?: readonly string[]): AnyModule {
    return moduleOf({
      id,
      label: id,
      provider: needs === undefined ? { Provider } : { Provider, needs },
    })
  }

  it('has no providers for a set that declares none', () => {
    expect(createModuleRegistry([commanded('blog', [])], NONE).providers).toEqual([])
  })

  it('keeps the providers in the order of the module list, skipping modules without one', () => {
    const outer = provided('outer')
    const plain = commanded('plain', [])
    const inner = provided('inner', ['outer'])

    const registry = createModuleRegistry([outer, plain, inner], NONE)

    expect(registry.providers.map((entry) => entry.module.id)).toEqual(['outer', 'inner'])
    expect(registry.providers[1]?.provider).toBe(inner.provider)
  })

  it('refuses a provider that needs a module the set does not have', () => {
    expect(() => createModuleRegistry([provided('inner', ['ghost'])], NONE)).toThrow(
      'module "inner": its provider needs "ghost", which is not a module of the set',
    )
  })

  it('refuses a provider that needs a module without a provider', () => {
    expect(() =>
      createModuleRegistry([commanded('plain', []), provided('inner', ['plain'])], NONE),
    ).toThrow('module "inner": its provider needs "plain", which has no provider')
  })

  it('refuses a provider that needs a module coming after it in the list', () => {
    expect(() =>
      createModuleRegistry([provided('inner', ['outer']), provided('outer')], NONE),
    ).toThrow('module "inner": its provider needs "outer", which must come before it in the list')
  })

  it('refuses a provider that needs its own module', () => {
    expect(() => createModuleRegistry([provided('loop', ['loop'])], NONE)).toThrow(
      'module "loop": its provider needs "loop", which is this module',
    )
  })
})

describe('folders in the registry', () => {
  function foldered(id: string, folders: readonly string[]): AnyModule {
    return moduleOf({ id, label: id, folders })
  }

  it('finds the module that owns a top folder of the vault, in any case', () => {
    const registry = createModuleRegistry(
      [foldered('questions', ['questions']), foldered('quiet', [])],
      NONE,
    )

    expect(registry.byFolder('questions')?.id).toBe('questions')
    expect(registry.byFolder('Questions')?.id).toBe('questions')
    expect(registry.byFolder('quiet')).toBeUndefined()
    expect(registry.byFolder('notes')).toBeUndefined()
  })

  it('refuses a folder outside the rule', () => {
    for (const folder of ['Questions', 'q/a', '', '1questions', 'questões']) {
      expect(() => createModuleRegistry([foldered('questions', [folder])], NONE)).toThrow(
        `module "questions": the folder "${folder}" must match`,
      )
    }
  })

  it('refuses a folder two modules declare, or one module twice', () => {
    expect(() =>
      createModuleRegistry([foldered('questions', ['bank']), foldered('decks', ['bank'])], NONE),
    ).toThrow('module "decks": the folder "bank" belongs to "questions"')
    expect(() => createModuleRegistry([foldered('questions', ['bank', 'bank'])], NONE)).toThrow(
      'module "questions": the folder "bank" is declared twice',
    )
  })

  it('refuses a folder the app keeps for itself', () => {
    expect(() =>
      createModuleRegistry([foldered('questions', ['courses'])], {
        ...NONE,
        folders: ['courses'],
      }),
    ).toThrow('module "questions": the folder "courses" is the app’s')
  })
})

describe('the opening’s balloon of a module', () => {
  function opening(id: string, order: number, text: string): AnyModule {
    return moduleOf({
      id,
      label: id,
      nav: { group: 'writing', order: 10, icon: () => null, opening: { order, text } },
    })
  }

  it('is kept as declared', () => {
    const blog = opening('blog', 70, 'Conte em posts o que você aprendeu.')
    expect(createModuleRegistry([blog], NONE).byId('blog')?.nav?.opening).toEqual({
      order: 70,
      text: 'Conte em posts o que você aprendeu.',
    })
  })

  it('refuses an order that is not a finite number, or an empty text', () => {
    expect(() => createModuleRegistry([opening('blog', Number.NaN, 'Escreva.')], NONE)).toThrow(
      'module "blog": its balloon in the opening needs a finite order',
    )
    expect(() => createModuleRegistry([opening('blog', 70, '  ')], NONE)).toThrow(
      'module "blog": its balloon in the opening needs a text',
    )
  })
})
