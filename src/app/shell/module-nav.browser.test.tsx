import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { SETTINGS_PATH, createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { App } from '@/app/App'
import { GUIDES_KEY } from '@/app/guides/guides'
import { APP_MODULES, startModules } from '@/app/modules'
import type { AnyModule } from '@/kernel'
import { createProbeModule, probeModule } from '@/app/testing/probe-module'
import { applyThemeToDocument } from '@/app/theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from '@/app/theme/theme'
import { createNavModeState } from './nav-mode'
import { createSidebarState } from './sidebar-state'

// A module's area in the navigation: the probe ("sonda") installed over the app's modules shows in
// every list of the areas only by being installed (the sidebar, the phone menu, the menu bar,
// "Áreas do app", "Novo"), hides and moves like any area of the app, and hidden takes its
// commands out of the palette and of "Novo".

let root: Root | undefined
let stop: (() => void) | undefined

beforeEach(async () => {
  await page.viewport(1440, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  stop?.()
  stop = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(
  options: { nav?: 'sidebar' | 'menubar'; hash?: string; probe?: AnyModule } = {},
): Promise<Session> {
  stop = startModules([...APP_MODULES, options.probe ?? probeModule])
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  const theme = createThemeController(
    {
      local: platform.local,
      systemQuery: {
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
      apply: applyThemeToDocument,
    },
    DEFAULT_THEME_SETTING,
  )
  if (options.hash !== undefined) location.hash = options.hash
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App
      platform={platform}
      session={session}
      theme={theme}
      sidebar={createSidebarState(platform.local, false)}
      navMode={createNavModeState(platform.local, options.nav ?? 'sidebar')}
      apple={false}
    />,
  )
  return session
}

async function storedItems(session: Session): Promise<unknown> {
  const fs = session.vaultFs()
  if (fs === null) return null
  const text = (await fs.readText(SETTINGS_PATH)).text
  return (JSON.parse(text) as { navigation?: { items?: unknown } }).navigation?.items
}

/** The sidebar's areas of one group, top to bottom. */
function sidebarGroup(label: string): string[] {
  const group = [...document.querySelectorAll('.app-sidebar .app-nav-group')].find(
    (candidate) => candidate.querySelector('.app-nav-group-label')?.textContent === label,
  )
  return [...(group?.querySelectorAll('.app-nav-label') ?? [])].map((name) => name.textContent)
}

const sidebar = () => page.getByRole('navigation', { name: 'Principal' }).first()

/** Opens the palette by its button and searches; Escape closes it again. */
async function paletteFinds(query: string) {
  await page.getByRole('button', { name: /Buscar comando ou nota/u }).click()
  const palette = page.getByRole('dialog')
  await userEvent.keyboard(query)
  await expect.element(palette.getByText(`Criar nota “${query}”`)).toBeVisible()
  return palette
}

describe('a module’s area in the navigation', () => {
  it('shows in the sidebar where it declares, leads to its screen and is marked there', async () => {
    await mount()
    const link = sidebar().getByRole('link', { name: 'Sonda' })
    await expect.element(link).toBeVisible()
    expect(link.element().getAttribute('href')).toBe('#/sonda')
    expect(sidebarGroup('Prática')).toEqual(['Problemas', 'Questões', 'Sonda'])
    expect(sidebarGroup('Biblioteca')).toEqual([
      'Notas',
      'Cursos',
      'Roadmaps',
      'Flashcards',
      'Leituras',
    ])
    await expect.element(link).not.toHaveAttribute('aria-current')

    await link.click()
    await expect.element(page.getByRole('heading', { level: 1, name: 'Sonda' })).toBeVisible()
    await expect.element(link).toHaveAttribute('aria-current', 'page')
  })

  it('hides from its right-click menu, taking its commands out of the palette and of "Novo"', async () => {
    await mount()
    await page.getByRole('button', { name: 'Novo' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Sonda' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    let palette = await paletteFinds('sonda')
    await expect.element(palette.getByText('Ir para a sonda')).toBeVisible()
    await expect.element(palette.getByText('Nova sonda')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(palette).not.toBeInTheDocument()

    await sidebar().getByRole('link', { name: 'Sonda' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Sonda' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Sonda' })).not.toBeInTheDocument()
    await expect
      .element(page.getByText('Sonda saiu da navegação. Os dados continuam guardados.'))
      .toBeVisible()

    palette = await paletteFinds('sonda')
    await expect.element(palette.getByText('Ir para a sonda')).not.toBeInTheDocument()
    await expect.element(palette.getByText('Nova sonda')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect.element(palette).not.toBeInTheDocument()

    await page.getByRole('button', { name: 'Novo' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Nota' })).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: 'Sonda' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    // Its screen, opened by a link, says the area is hidden.
    location.hash = '#/sonda'
    await expect.element(page.getByText('A área Sonda está oculta na navegação.')).toBeVisible()
    await page.getByRole('button', { name: 'Mostrar Sonda' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Sonda' })).toBeVisible()
  })

  it('is listed in "Áreas do app", moves there by the keyboard, and the move is kept', async () => {
    const session = await mount({ hash: '#/configuracoes/aparencia' })
    const section = page.getByRole('group', { name: 'Áreas do app' })
    await expect.element(section.getByRole('switch', { name: 'Mostrar Sonda' })).toBeChecked()
    const handle = section.getByRole('button', { name: /^Sonda, 12 de 14: mover/u })
    await expect.element(handle).toBeVisible()
    handle.element().focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect
      .element(section.getByText('Sonda agora está em Prática, 2 de 3.'))
      .toBeInTheDocument()
    await expect.poll(() => sidebarGroup('Prática')).toEqual(['Problemas', 'Sonda', 'Questões'])
    await expect
      .poll(async () => {
        const items = (await storedItems(session)) as { area?: string; group?: string }[] | null
        return items?.slice(-6)
      })
      .toEqual([
        { group: 'practice' },
        { area: 'problems' },
        { area: 'sonda' },
        { area: 'questions' },
        { group: 'writing' },
        { area: 'blog' },
      ])
  })

  it('shows in the menu bar, in its group’s place', async () => {
    await mount({ nav: 'menubar' })
    const bar = page.getByRole('menubar', { name: 'Áreas' })
    await expect.element(bar.getByRole('menuitem', { name: 'Sonda' })).toBeVisible()
    const names = [...bar.element().querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    )
    expect(names.indexOf('Sonda')).toBe(names.indexOf('Questões') + 1)
  })

  it('shows in the phone menu', async () => {
    await page.viewport(390, 844)
    await mount()
    await page.getByRole('button', { name: 'Abrir menu' }).click()
    const menu = page.getByRole('dialog')
    await expect.element(menu.getByRole('link', { name: 'Sonda' })).toBeVisible()
  })

  it('is in "Novo" at the place its module declares', async () => {
    await mount()
    await page.getByRole('button', { name: 'Novo' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Sonda' })).toBeVisible()
    const items = [...document.querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    )
    expect(items.indexOf('Sonda')).toBe(items.indexOf('Post do blog') + 1)
    expect(items.indexOf('Leitura')).toBe(items.indexOf('Tarefa') + 1)
    expect(items.indexOf('Desenho')).toBe(items.indexOf('Leitura') + 1)
  })

  it('shows its count beside it, said as one phrase with its name', async () => {
    const days: string[] = []
    const count = {
      read: (source: { index: { tasks(): Promise<unknown> } }, today: string) => {
        days.push(today)
        return source.index.tasks().then(() => 3)
      },
      spoken: (n: number) => `${String(n)} sondas abertas`,
    }
    await mount({ probe: createProbeModule({ count }) })
    const link = sidebar().getByRole('link', { name: 'Sonda, 3 sondas abertas' })
    await expect.element(link).toBeVisible()
    const number = link.element().querySelector('.app-nav-count')
    expect(number?.textContent).toBe('3')
    expect(number?.getAttribute('aria-hidden')).toBe('true')
    expect(days[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
    root?.unmount()
    stop?.()
    document.body.replaceChildren()

    await mount({ nav: 'menubar', probe: createProbeModule({ count }) })
    const top = page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda, 3 sondas abertas' })
    await expect.element(top).toBeVisible()
    const shownNumber = [...top.element().querySelectorAll('[aria-hidden="true"]')].map(
      (part) => part.textContent,
    )
    expect(shownNumber).toContain('3')
  })

  it('shows no count for zero, nor when it cannot be read', async () => {
    for (const read of [() => Promise.resolve(0), () => Promise.reject(new Error('unreadable'))]) {
      let reads = 0
      await mount({
        probe: createProbeModule({
          count: {
            read: () => {
              reads++
              return read()
            },
            spoken: (n) => `${String(n)} sondas abertas`,
          },
        }),
      })
      await expect.poll(() => reads).toBeGreaterThan(0)
      const link = sidebar().getByRole('link', { name: 'Sonda', exact: true })
      await expect.element(link).toBeVisible()
      expect(link.element().querySelector('.app-nav-count')).toBeNull()
      root?.unmount()
      stop?.()
      document.body.replaceChildren()
    }
  })
})

describe('a module’s menu in the menu bar', () => {
  /** Opens a top item's menu from the keyboard and gives its items' names, in order. */
  async function openMenu(name: string): Promise<string[]> {
    page.getByRole('menubar').getByRole('menuitem', { name }).element().focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByRole('menu')).toBeVisible()
    return [...page.getByRole('menu').element().querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    )
  }

  /** The text of the menu that is open. */
  const menuText = () => page.getByRole('menu').element().textContent

  it('lists what the module declares, and an item goes to its place', async () => {
    await mount({ nav: 'menubar' })
    await expect
      .element(page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda' }))
      .toBeVisible()
    await openMenu('Sonda')
    const menu = page.getByRole('menu')
    await expect.element(menu.getByRole('menuitem', { name: 'Exemplo' })).toBeVisible()
    expect(
      [...menu.element().querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toEqual(['Todas as sondas', 'Exemplo'])
    expect(menu.element().querySelectorAll('[role="separator"]')).toHaveLength(1)
    await page.getByRole('menu').getByRole('menuitem', { name: 'Exemplo' }).click()
    await expect.element(page.getByText('Item exemplo, aba resumo')).toBeVisible()
    expect(location.hash).toBe('#/sonda/item/exemplo')
  })

  it('reads what its menu shows when the menu arrives, and again when its folder changes', async () => {
    const session = await mount({ nav: 'menubar' })
    await expect
      .element(page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda' }))
      .toBeVisible()
    await expect
      .poll(() => openMenu('Sonda').then(() => menuText()))
      .toContain('0 arquivos na sonda')
    await userEvent.keyboard('{Escape}')

    const fs = session.vaultFs()
    if (fs === null) throw new Error('no vault')
    await fs.write('sonda/Exemplo.md', 'Uma nota da sonda.\n')
    // A change elsewhere does not concern it; one in its folder is read again (a few seconds later).
    await expect
      .poll(() => openMenu('Sonda').then(() => menuText()), { timeout: 10_000 })
      .toContain('1 arquivo na sonda')
  })

  it('reads with the vault’s index, and again when the event log changes', async () => {
    const session = await mount({ nav: 'menubar', hash: '#/sonda' })
    await expect
      .element(page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda' }))
      .toBeVisible()
    await expect.poll(() => openMenu('Sonda').then(() => menuText())).toContain('0 no índice')
    await userEvent.keyboard('{Escape}')

    const fs = session.vaultFs()
    if (fs === null) throw new Error('no vault')
    await fs.write('sonda/Exemplo.md', 'Uma nota da sonda.\n')
    await expect
      .poll(() => openMenu('Sonda').then(() => menuText()), { timeout: 10_000 })
      .toContain('1 no índice')
    const before = Number(/Leitura (\d+)/u.exec(menuText())?.[1])
    await userEvent.keyboard('{Escape}')

    // An event written to the log: the menu reads again, at once.
    await userEvent.click(page.getByRole('button', { name: 'Registrar na sonda' }))
    await expect
      .poll(() => openMenu('Sonda').then(() => Number(/Leitura (\d+)/u.exec(menuText())?.[1])))
      .toBeGreaterThan(before)
  })

  it('reads again after a change in any folder with `anywhere`, and only in its own without', async () => {
    const reading = async () => {
      await openMenu('Sonda')
      const read = Number(/Leitura (\d+)/u.exec(menuText())?.[1])
      await userEvent.keyboard('{Escape}')
      return read
    }
    const write = async (session: Session) => {
      const fs = session.vaultFs()
      if (fs === null) throw new Error('no vault')
      await fs.write(`notes/Outra ${String(Date.now())}.md`, 'Fora da sonda.\n')
    }

    // Without it, a change elsewhere does not concern the menu.
    const quiet = await mount({ nav: 'menubar' })
    await expect.poll(reading).toBeGreaterThan(0)
    const before = await reading()
    await write(quiet)
    await new Promise((resolve) => setTimeout(resolve, 3000))
    expect(await reading()).toBe(before)
    stop?.()
    root?.unmount()
    document.body.replaceChildren()

    const anywhere = await mount({
      nav: 'menubar',
      probe: createProbeModule({
        menu: () =>
          import('@/app/testing/probe-menu').then(({ menu }) => ({
            menu: { ...menu, anywhere: true },
          })),
      }),
    })
    await expect.poll(reading).toBeGreaterThan(0)
    const first = await reading()
    await write(anywhere)
    await expect.poll(reading, { timeout: 10_000 }).toBeGreaterThan(first)
  })

  it('shows what does not need a read when reading fails, and the bar stays', async () => {
    let reads = 0
    await mount({
      nav: 'menubar',
      probe: createProbeModule({
        menu: () =>
          import('@/app/testing/probe-menu').then(({ menu }) => ({
            menu: {
              ...menu,
              read: () => {
                reads++
                return Promise.reject(new Error('unreadable'))
              },
            },
          })),
      }),
    })
    await expect
      .element(page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda' }))
      .toBeVisible()
    await expect.poll(() => openMenu('Sonda').then(() => reads)).toBeGreaterThan(0)
    expect(await openMenu('Sonda')).toEqual(['Todas as sondas', 'Exemplo'])
    expect(menuText()).not.toContain('arquivo')
    await page.getByRole('menu').getByRole('menuitem', { name: 'Exemplo' }).click()
    await expect.element(page.getByText('Item exemplo, aba resumo')).toBeVisible()
  })

  it('stays one item to the area when its code cannot be loaded', async () => {
    let tries = 0
    await mount({
      nav: 'menubar',
      probe: createProbeModule({
        menu: () => {
          tries++
          return Promise.reject(new Error('offline'))
        },
      }),
    })
    await expect
      .element(page.getByRole('menubar').getByRole('menuitem', { name: 'Sonda' }))
      .toBeVisible()
    await expect.poll(() => tries).toBeGreaterThan(0)
    expect(await openMenu('Sonda')).toEqual(['Sonda'])
    await page.getByRole('menu').getByRole('menuitem', { name: 'Sonda' }).click()
    await expect.element(page.getByRole('heading', { level: 1, name: 'Sonda' })).toBeVisible()
    expect(location.hash).toBe('#/sonda')
  })

  it('is not loaded while the sidebar is used', async () => {
    let tries = 0
    await mount({
      probe: createProbeModule({
        menu: () => {
          tries++
          return import('@/app/testing/probe-menu')
        },
      }),
    })
    await expect.element(sidebar().getByRole('link', { name: 'Sonda' })).toBeVisible()
    await sidebar().getByRole('link', { name: 'Sonda' }).click()
    await expect.element(page.getByRole('heading', { level: 1, name: 'Sonda' })).toBeVisible()
    expect(tries).toBe(0)
  })
})
