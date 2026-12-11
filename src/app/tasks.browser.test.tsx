import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { getCommands, runCommand, type Command } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { Platform, VaultFS } from '@/platform/types'
import { createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache, createVault, localDate } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// Tarefas as the rest of the app knows it, wherever its code lives: its two commands, the way
// '#/tasks' goes to the view used last on this device (kept across a reload), its views as one
// screen (switching keeps the keyboard on the view's button), its pane's title, the count beside
// it in the navigation and in the menu bar, its menu in the menu bar, "Para hoje" on Início, and
// the quick capture from any screen.

const today = localDate(new Date())
const tomorrow = localDate(new Date(Date.now() + 24 * 3_600_000 + 60_000))

let root: Root | undefined
let session: Session | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

/** A platform with a vault already made, holding `files`. */
async function platformWith(files: Record<string, string> = {}): Promise<Platform> {
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  return platform
}

/** The app on `platform` (a page load), in the sidebar or the menu bar, at `hash`. */
async function mount(
  platform: Platform,
  options: { nav?: 'sidebar' | 'menubar'; hash?: string } = {},
): Promise<VaultFS> {
  root?.unmount()
  session?.dispose()
  const opened = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
  })
  session = opened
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
  location.hash = options.hash ?? '#/'
  document.body.replaceChildren()
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await opened.open()
  root.render(
    <App
      platform={platform}
      session={opened}
      theme={theme}
      sidebar={createSidebarState(platform.local, false)}
      navMode={createNavModeState(platform.local, options.nav ?? 'sidebar')}
      apple={false}
    />,
  )
  await expect
    .element(
      options.nav === 'menubar'
        ? page.getByRole('menubar')
        : page.getByRole('navigation', { name: 'Principal' }).first(),
    )
    .toBeVisible()
  const fs = opened.vaultFs()
  if (fs === null) throw new Error('no vault')
  return fs
}

function command(id: string): Command {
  const found = getCommands().find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`no command ${id}`)
  return found
}

const heading = () => page.getByRole('heading', { level: 1, name: 'Tarefas' })
const view = (name: string) => page.getByRole('radio', { name })
const sidebar = () => page.getByRole('navigation', { name: 'Principal' }).first()

describe('the commands of Tarefas', () => {
  it('keep their ids, titles, groups and words; "Ir para Tarefas" goes to the view used last', async () => {
    await mount(await platformWith())
    const described = ['nav.tasks', 'tasks.capture'].map((id) => {
      const { title, group, keywords } = command(id)
      return { id, title, group, keywords }
    })
    expect(described).toEqual([
      {
        id: 'nav.tasks',
        title: 'Ir para Tarefas',
        group: 'Navegação',
        keywords: ['tarefas', 'tasks', 'todo', 'hoje', 'pendencias'],
      },
      {
        id: 'tasks.capture',
        title: 'Anotar tarefa',
        group: 'Tarefas',
        keywords: ['anotar', 'nova tarefa', 'capturar', 'todo', 'task', 'adicionar'],
      },
    ])

    expect(runCommand('nav.tasks')).toBe(true)
    await expect.element(heading()).toBeVisible()
    await expect.poll(() => location.hash).toBe('#/tasks/hoje')
  })
})

describe('Tarefas’ views', () => {
  it('go from #/tasks to the view used last on this device, kept across a reload', async () => {
    const platform = await platformWith()
    await mount(platform, { hash: '#/tasks' })
    await expect.element(heading()).toBeVisible()
    await expect.poll(() => location.hash).toBe('#/tasks/hoje')
    await expect.element(view('Hoje')).toBeChecked()

    location.hash = '#/tasks/proximas'
    await expect.element(view('Próximas')).toBeChecked()
    await expect.poll(() => platform.local.get('tasks-view')).toBe('proximas')

    await mount(platform, { hash: '#/tasks' })
    await expect.element(view('Próximas')).toBeChecked()
    await expect.poll(() => location.hash).toBe('#/tasks/proximas')
  })

  it('are one screen: switching keeps it mounted and the keyboard on the view’s button', async () => {
    await mount(await platformWith(), { hash: '#/tasks/hoje' })
    await expect.element(view('Hoje')).toBeChecked()
    const screen = document.querySelector('.tasks')
    expect(screen).not.toBeNull()

    ;(view('Hoje').element() as HTMLElement).focus()
    // Held down as a person presses it: Radix chooses the option focused while an arrow is down.
    await userEvent.keyboard('{ArrowRight>}')
    await userEvent.keyboard('{/ArrowRight}')

    await expect.element(view('Próximas')).toBeChecked()
    await expect.poll(() => location.hash).toBe('#/tasks/proximas')
    await expect.element(view('Próximas')).toHaveFocus()
    expect(document.querySelector('.tasks')).toBe(screen)
    expect(heading().element()).not.toBe(document.activeElement)
  })

  it('title their pane "Tarefas"', async () => {
    await mount(await platformWith(), { hash: '#/tasks/por-nota' })
    await expect.element(heading()).toBeVisible()
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => document.querySelectorAll('[data-pane-id]').length).toBe(2)
    const titles = [...document.querySelectorAll('.app-pane-title')].map(
      (title) => title.textContent,
    )
    expect(titles).toContain('Tarefas')
    expect(
      [...document.querySelectorAll('[data-pane-id]')].map((pane) =>
        pane.getAttribute('aria-label'),
      ),
    ).toContain('Painel 1 de 2: Tarefas')
  })
})

describe('the count of Tarefas', () => {
  it('says how many tasks are due today, hides at zero, and follows a task ticked', async () => {
    const fs = await mount(
      await platformWith({
        'notes/Plano.md': `- [ ] heapify @due(${today})\n- [ ] provar @due(${today})\n- [ ] depois @due(${tomorrow})\n`,
      }),
    )
    const link = sidebar().getByRole('link', { name: 'Tarefas, 2 tarefas para hoje' })
    await expect.element(link).toBeVisible()
    const count = link.element().querySelector('.app-nav-count')
    expect(count?.textContent).toBe('2')
    expect(count?.getAttribute('aria-hidden')).toBe('true')

    await userEvent.click(page.getByRole('checkbox', { name: 'heapify' }))
    await expect
      .poll(() => fs.readText('notes/Plano.md').then((read) => read.text), { timeout: 5000 })
      .toContain('- [x] heapify')
    await expect
      .element(sidebar().getByRole('link', { name: 'Tarefas, 1 tarefa para hoje' }), {
        timeout: 10_000,
      })
      .toBeVisible()

    await userEvent.click(page.getByRole('checkbox', { name: 'provar' }))
    await expect
      .element(sidebar().getByRole('link', { name: 'Tarefas', exact: true }), { timeout: 10_000 })
      .toBeVisible()
    expect(sidebar().element().querySelector('[data-area="tasks"] .app-nav-count')).toBeNull()
  })

  it('shows in the menu bar, and its menu lists the views with their numbers', async () => {
    const fs = await mount(
      await platformWith({
        'notes/Plano.md': `- [ ] heapify @due(${today})\n- [ ] depois @due(${tomorrow})\n- [ ] sem data\n`,
        'notes/Outra.md': '- [ ] outra\n',
      }),
      { nav: 'menubar' },
    )
    const top = page.getByRole('menubar').getByRole('menuitem', {
      name: 'Tarefas, 1 tarefa para hoje',
    })
    await expect.element(top).toBeVisible()

    const open = async () => {
      top.element().focus()
      await userEvent.keyboard('{ArrowDown}')
      await expect.element(page.getByRole('menu')).toBeVisible()
      // What each item says: its name when it has one, else its label.
      return [...page.getByRole('menu').element().querySelectorAll('[role="menuitem"]')].map(
        (item) => item.querySelector('.ui-visually-hidden')?.textContent ?? item.textContent,
      )
    }
    await expect
      .poll(open, { timeout: 10_000 })
      .toEqual(['Hoje, 1 tarefa', 'Próximas, 3 tarefas', 'Por nota, 2 notas com tarefas'])
    await page.getByRole('menu').getByRole('menuitem', { name: 'Próximas, 3 tarefas' }).click()
    await expect.poll(() => location.hash).toBe('#/tasks/proximas')

    // A task written in any note is read again (a few seconds later).
    await fs.write('notes/Nova.md', '- [ ] nova\n')
    await expect
      .poll(
        async () => {
          await userEvent.keyboard('{Escape}')
          return open()
        },
        { timeout: 10_000 },
      )
      .toEqual(['Hoje, 1 tarefa', 'Próximas, 4 tarefas', 'Por nota, 3 notas com tarefas'])
  })
})

describe('"Para hoje" on Início', () => {
  it('captures for today, lists today’s tasks, ticks them and leads to Hoje', async () => {
    const fs = await mount(
      await platformWith({ 'notes/Plano.md': `- [ ] heapify @due(${today})\n` }),
    )
    const block = page.getByRole('region', { name: 'Para hoje' })
    await expect.element(block.getByRole('checkbox', { name: 'heapify' })).toBeVisible()
    expect(
      block.getByRole('link', { name: 'Todas as tarefas' }).element().getAttribute('href'),
    ).toBe('#/tasks/hoje')

    const field = block.getByRole('textbox', { name: 'Tarefa' })
    await userEvent.click(field)
    await userEvent.keyboard('nova de hoje{Enter}')
    await expect
      .poll(async () => {
        const daily = (await fs.list('daily')).find((entry) => entry.kind === 'file')
        return daily === undefined ? '' : (await fs.readText(daily.path)).text
      })
      .toContain(`- [ ] nova de hoje @due(${today})`)

    await userEvent.click(block.getByRole('checkbox', { name: 'heapify' }))
    await expect
      .poll(() => fs.readText('notes/Plano.md').then((read) => read.text))
      .toContain('- [x] heapify')
  })
})

describe('the quick capture', () => {
  it('opens from "Novo" on any screen, takes the keyboard, and writes to today’s note', async () => {
    const fs = await mount(await platformWith(), { hash: '#/notes?recentes' })
    const novo = page.getByRole('button', { name: 'Novo', exact: true })
    await userEvent.click(novo)
    await userEvent.click(page.getByRole('menuitem', { name: 'Tarefa', exact: true }))
    const field = page.getByRole('dialog').getByRole('textbox', { name: 'Tarefa' })
    await expect.element(field).toHaveFocus()

    await userEvent.keyboard('levar o lixo{Enter}')
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect
      .poll(async () => {
        const daily = (await fs.list('daily')).find((entry) => entry.kind === 'file')
        return daily === undefined ? '' : (await fs.readText(daily.path)).text
      })
      .toContain('- [ ] levar o lixo')
    expect(location.hash).toBe('#/notes?recentes')
  })
})
