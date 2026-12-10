import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import {
  SETTINGS_PATH,
  createIndex,
  createMemoryIndexCache,
  createVault,
  exportVault,
} from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// The areas' layout in the app: "Áreas do app" in Configurações (order by the keyboard, groups,
// "Mostrar", "Restaurar a ordem padrão"), the right-click menu of the sidebar and of the menu bar,
// "Novo" and the palette without a hidden area, the line over a hidden area's screen, and the layout
// kept in the vault's settings (`navigation.items`), shown from the first frame and followed when it
// is read again without taking the app down.

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1440, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(
  options: {
    settings?: unknown
    nav?: 'sidebar' | 'menubar'
    hash?: string
    /** Called with the app's container before the app is rendered in it. */
    before?: (container: HTMLElement) => void
  } = {},
): Promise<Session> {
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  if (options.settings !== undefined)
    await fs.write(SETTINGS_PATH, JSON.stringify(options.settings))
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
  options.before?.(container)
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

/** The sidebar's groups, each with its destinations, top to bottom. */
function sidebarGroups(): [string, string[]][] {
  return [...document.querySelectorAll('.app-sidebar .app-nav-group')].map((group) => [
    group.querySelector('.app-nav-group-label')?.textContent ?? '',
    [...group.querySelectorAll('.app-nav-label')].map((label) => label.textContent),
  ])
}

const sidebar = () => page.getByRole('navigation', { name: 'Principal' }).first()

describe('Áreas do app', () => {
  it('moves an area into another group by the keyboard, says where, and keeps it', async () => {
    const session = await mount({ hash: '#/configuracoes/aparencia' })
    const section = page.getByRole('group', { name: 'Áreas do app' })
    const handle = section.getByRole('button', { name: /^Cursos, 5 de 13: mover/u })
    await expect.element(handle).toBeVisible()
    handle.element().focus()
    for (let step = 0; step < 4; step++) await userEvent.keyboard('{ArrowDown}')
    await expect
      .element(section.getByText('Cursos agora está em Prática, 1 de 3.'))
      .toBeInTheDocument()
    await expect
      .element(section.getByRole('button', { name: /^Cursos, 9 de 13: mover/u }))
      .toHaveFocus()
    await expect.poll(sidebarGroups).toEqual([
      ['Hoje', ['Início', 'Tarefas', 'Revisão']],
      ['Biblioteca', ['Notas', 'Roadmaps', 'Flashcards', 'Leituras']],
      ['Prática', ['Cursos', 'Problemas', 'Questões']],
      ['Escrita', ['Blog']],
    ])
    await expect
      .poll(() => storedItems(session))
      .toEqual([
        { group: 'today' },
        { area: 'home' },
        { area: 'tasks' },
        { area: 'review' },
        { group: 'library' },
        { area: 'notes' },
        { area: 'tracks' },
        { area: 'decks' },
        { area: 'readings' },
        { group: 'practice' },
        { area: 'courses' },
        { area: 'problems' },
        { area: 'questions' },
        { group: 'writing' },
        { area: 'blog' },
      ])
  })

  it('hides an area with its switch (its group goes when empty), and restores the default', async () => {
    await mount({ hash: '#/configuracoes/aparencia' })
    const section = page.getByRole('group', { name: 'Áreas do app' })
    await section.getByRole('switch', { name: 'Mostrar Blog' }).click()
    await expect.element(section.getByRole('switch', { name: 'Mostrar Blog' })).not.toBeChecked()
    await expect.poll(() => sidebarGroups().map(([group]) => group)).not.toContain('Escrita')
    await expect
      .element(section.getByText('Nenhuma área à mostra: o grupo some da barra.'))
      .toBeVisible()
    // Início stays first and shown: no switch for it.
    await expect
      .element(section.getByRole('switch', { name: 'Mostrar Início' }))
      .not.toBeInTheDocument()

    const restore = section.getByRole('button', { name: 'Restaurar a ordem padrão' })
    await restore.click()
    await expect.element(section.getByRole('switch', { name: 'Mostrar Blog' })).toBeChecked()
    await expect.element(restore).toBeDisabled()
    await expect.poll(() => sidebarGroups().map(([group]) => group)).toContain('Escrita')
  })

  it('shows the layout kept in the vault from the first frame, ignoring what it does not know', async () => {
    // The sidebar as it first appears in the page, before anything could change it.
    let first: [string, string[]][] | null = null
    const watcher = new MutationObserver(() => {
      if (first === null && document.querySelector('.app-sidebar .app-nav-group') !== null) {
        first = sidebarGroups()
        watcher.disconnect()
      }
    })
    await mount({
      before: (container) => {
        watcher.observe(container, { childList: true, subtree: true })
      },
      settings: {
        navigation: {
          items: [
            { group: 'today' },
            { area: 'home' },
            { area: 'weather' },
            { area: 'decks', hidden: true },
            { group: 'writing' },
            { area: 'blog' },
          ],
        },
      },
    })
    const home = sidebar().getByRole('link', { name: 'Início' })
    await expect.element(home).toBeVisible()
    expect(sidebarGroups()[0]).toEqual(['Hoje', ['Início', 'Tarefas', 'Revisão']])
    expect(sidebarGroups()[1]).toEqual(['Escrita', ['Blog']])
    expect(document.querySelector('.app-sidebar [data-area="decks"]')).toBeNull()
    // No frame with another order before it: the first sidebar is already the one kept.
    expect(first).toEqual(sidebarGroups())
  })
})

/** Blog alone in Escrita, right after Hoje. */
const blogAfterToday = {
  navigation: {
    items: [{ group: 'today' }, { area: 'home' }, { group: 'writing' }, { area: 'blog' }],
  },
}

describe('the layout read again', () => {
  it('keeps the app on screen when a copy of the vault is restored, then shows its layout', async () => {
    const session = await mount({ hash: '#/configuracoes/dados', settings: blogAfterToday })
    await expect
      .element(page.getByRole('button', { name: 'Fazer cópia de segurança' }))
      .toBeVisible()
    // A copy of this vault with Blog after Hoje; then the vault goes back to the default order.
    const fs = session.vaultFs()
    if (fs === null) throw new Error('no open vault')
    const bytes = (await exportVault(fs)) as Uint8Array<ArrayBuffer>
    await fs.write(SETTINGS_PATH, '{}')
    await expect.poll(() => sidebarGroups()[1]?.[0]).toBe('Biblioteca')
    // Whether the app gives way to the opening screen at any moment from here on.
    let replaced = false
    const watcher = new MutationObserver(() => {
      if (document.querySelector('.setup-loading') !== null) replaced = true
    })
    watcher.observe(document.body, { childList: true, subtree: true })

    await userEvent.upload(
      page.getByLabelText('Arquivo da cópia de segurança'),
      new File([bytes], 'copia.zip', { type: 'application/zip' }),
    )
    await page.getByRole('button', { name: 'Substituir meus dados' }).click()

    // The import's own line stays: the screen that says it was never taken down.
    await expect.element(page.getByText('Cópia restaurada: 2 arquivos.')).toBeVisible()
    await expect.poll(() => sidebarGroups()[1]).toEqual(['Escrita', ['Blog']])
    watcher.disconnect()
    expect(replaced).toBe(false)
  })
})

describe('the right-click menu of the navigation', () => {
  it('hides an area of the sidebar, and its screen opened by a link offers to show it again', async () => {
    await mount()
    await sidebar().getByRole('link', { name: 'Blog' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Blog' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Blog' })).not.toBeInTheDocument()
    await expect
      .element(page.getByText('Blog saiu da navegação. Os dados continuam guardados.'))
      .toBeVisible()

    location.hash = '#/blog'
    await expect.element(page.getByText('A área Blog está oculta na navegação.')).toBeVisible()
    await page.getByRole('button', { name: 'Mostrar Blog' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Blog' })).toBeVisible()
    await expect
      .element(page.getByText('A área Blog está oculta na navegação.'))
      .not.toBeInTheDocument()
  })

  it('undoes the hiding of an area alone, keeping what changed since', async () => {
    await mount({ hash: '#/configuracoes/aparencia' })
    await sidebar().getByRole('link', { name: 'Blog' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Blog' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Blog' })).not.toBeInTheDocument()

    // Meanwhile, Leituras is hidden in Configurações.
    const section = page.getByRole('group', { name: 'Áreas do app' })
    await section.getByRole('switch', { name: 'Mostrar Leituras' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Leituras' })).not.toBeInTheDocument()

    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect.element(sidebar().getByRole('link', { name: 'Blog' })).toBeVisible()
    await expect.element(sidebar().getByRole('link', { name: 'Leituras' })).not.toBeInTheDocument()
    await expect
      .element(section.getByRole('switch', { name: 'Mostrar Leituras' }))
      .not.toBeChecked()
  })

  it('opens from the keyboard and leaves the keyboard on the next area after hiding one', async () => {
    await mount()
    const readings = sidebar().getByRole('link', { name: 'Leituras' })
    await expect.element(readings).toBeVisible()
    readings.element().focus()
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')
    const hide = page.getByRole('menuitem', { name: 'Ocultar Leituras' })
    await expect.element(hide).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: 'Organizar áreas…' })).toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(readings).not.toBeInTheDocument()
    await expect.element(sidebar().getByRole('link', { name: 'Problemas' })).toHaveFocus()
  })

  it('offers only "Organizar áreas…" on Início, which opens the section with the keyboard in it', async () => {
    await mount()
    await sidebar().getByRole('link', { name: 'Início' }).click({ button: 'right' })
    await expect.element(page.getByRole('menuitem', { name: /^Ocultar/u })).not.toBeInTheDocument()
    await page.getByRole('menuitem', { name: 'Organizar áreas…' }).click()
    await expect.element(page.getByRole('group', { name: 'Áreas do app' })).toHaveFocus()
    expect(location.hash).toBe('#/configuracoes/aparencia')
  })

  it('hides an area from the menu bar', async () => {
    await mount({ nav: 'menubar' })
    const bar = page.getByRole('menubar', { name: 'Áreas' })
    const courses = bar.getByRole('menuitem', { name: 'Cursos' })
    await expect.element(courses).toBeVisible()
    await courses.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Cursos' }).click()
    await expect.element(courses).not.toBeInTheDocument()
    await expect.element(bar.getByRole('menuitem', { name: 'Roadmaps' })).toBeVisible()
  })
})

describe('a hidden area elsewhere', () => {
  it('leaves "Novo" and the palette without its ways to go and to make', async () => {
    await mount({
      settings: { navigation: { items: [{ area: 'blog', hidden: true }] } },
    })
    await page.getByRole('button', { name: 'Novo' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Nota' })).toBeVisible()
    await expect
      .element(page.getByRole('menuitem', { name: 'Post do blog' }))
      .not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    await userEvent.keyboard('{Control>}k{/Control}')
    const palette = page.getByRole('dialog')
    await userEvent.keyboard('Flashcards')
    await expect.element(palette.getByText('Ir para Flashcards')).toBeVisible()
    // Select all is the browser's, by the machine's key (⌘A on macOS).
    await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}Blog')
    await expect.element(palette.getByText('Criar nota “Blog”')).toBeVisible()
    await expect.element(palette.getByText('Ir para Blog')).not.toBeInTheDocument()
    await expect.element(palette.getByText('Novo post do blog')).not.toBeInTheDocument()
  })
})

describe('Notas hidden', () => {
  const hidden = { navigation: { items: [{ area: 'notes', hidden: true }] } }

  it('takes "Minhas notas" out of the sidebar and the palette its folder commands', async () => {
    await mount({ settings: hidden })
    await expect.element(sidebar().getByRole('link', { name: 'Tarefas' })).toBeVisible()
    expect(document.querySelector('.app-sidebar')?.textContent).not.toContain('Minhas notas')

    await userEvent.keyboard('{Control>}k{/Control}')
    const palette = page.getByRole('dialog')
    await userEvent.keyboard('pasta')
    await expect.element(palette.getByText('Criar nota “pasta”')).toBeVisible()
    await expect.element(palette.getByText('Nova pasta')).not.toBeInTheDocument()
    await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}barra lateral')
    await expect
      .element(palette.getByText('Mostrar todos os arquivos na barra lateral'))
      .not.toBeInTheDocument()
  })

  it('takes "Minhas notas" out of the phone menu', async () => {
    await page.viewport(390, 844)
    await mount({ settings: hidden })
    await page.getByRole('button', { name: 'Abrir menu' }).click()
    const menu = page.getByRole('dialog')
    await expect.element(menu.getByRole('link', { name: 'Tarefas' })).toBeVisible()
    expect(menu.element().textContent).not.toContain('Minhas notas')
  })
})
