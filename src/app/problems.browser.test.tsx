import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { getCommands, isAvailable, runCommand, type Command } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { Platform, VaultFS } from '@/platform/types'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, planProblem } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// Problemas as the rest of the app knows it, wherever its code lives: its commands in the palette
// (ids, titles, groups, words, and when running and concluding are offered), its workspace in a
// pane (the pane's title, its header, one editor per problem, the statement beside it), and the
// sizes of the workspace's areas kept on the device.

const TITLE = 'Soma de dois'

/**
 * The problem's folder, a new one in each test: its name differs from its title, which the
 * workspace's heading shows. A page opens a problem's statement beside it once per pane and
 * problem, and this page lives through every test of the file.
 */
let FOLDER = ''
let DIR = ''
let STATEMENT = ''
let serial = 0

let root: Root | undefined

beforeEach(async () => {
  serial += 1
  FOLDER = `two-sum-${String(serial)}`
  DIR = `problems/${FOLDER}`
  STATEMENT = `${DIR}/problem.md`
  await page.viewport(1280, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function writeProblem(fs: VaultFS): Promise<void> {
  const planned = planProblem({
    title: TITLE,
    entry: 'twoSum',
    lang: 'js',
    statement: 'Devolva os índices dos dois números que somam o alvo.',
    cases: [{ args: [[2, 7, 11, 15], 9], expected: [0, 1] }],
  })
  for (const file of planned.plan.files) await fs.write(`${DIR}/${file.name}`, file.text)
}

async function mount(
  prepare: (platform: Platform) => Promise<void> = () => Promise.resolve(),
): Promise<Platform> {
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  await prepare(platform)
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
      apple={false}
    />,
  )
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  const fs = session.vaultFs()
  if (fs === null) throw new Error('no vault')
  await writeProblem(fs)
  return platform
}

const panes = () => [...document.querySelectorAll<HTMLElement>('[data-pane-id]')]

/** The pane that holds the problem's workspace. */
function workspacePane(): HTMLElement | undefined {
  return panes().find((pane) => pane.querySelector('.prob-ws') !== null)
}

/** The pane that shows the statement as a note. */
function statementPane(): HTMLElement | undefined {
  return panes().find((pane) => pane.querySelector('.prob-ws') === null)
}

const focusedPaneId = () =>
  panes()
    .find((pane) => pane.hasAttribute('data-focused'))
    ?.getAttribute('data-pane-id') ?? null

async function openWorkspace(): Promise<void> {
  location.hash = `#/${DIR}`
  await expect
    .element(page.getByRole('button', { name: 'Executar', exact: true }), { timeout: 10_000 })
    .toBeVisible()
  // The statement, beside it, has the same title: the workspace's own heading is the one.
  await expect.poll(() => document.querySelector('.prob-ws h1')?.textContent).toBe(TITLE)
}

function command(id: string): Command {
  const found = getCommands().find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`no command ${id}`)
  return found
}

const described = (commands: readonly Command[]) =>
  commands.map(({ id, title, group, keywords }) => ({ id, title, group, keywords }))

describe('the commands of Problemas', () => {
  it('keep their ids, titles, groups and words, in two runs of the palette', async () => {
    await mount()
    const all = getCommands()
    const at = (id: string) => all.findIndex((candidate) => candidate.id === id)
    expect(described(all.slice(at('nav.problems'), at('nav.problems') + 2))).toEqual([
      {
        id: 'nav.problems',
        title: 'Ir para Problemas',
        group: 'Navegação',
        keywords: ['problemas', 'algoritmos', 'leetcode', 'exercicios', 'problems'],
      },
      {
        id: 'problems.new',
        title: 'Novo problema',
        group: 'Problemas',
        keywords: ['problema', 'algoritmo', 'leetcode', 'novo', 'criar', 'problem'],
      },
    ])
    expect(described(all.slice(at('problems.run'), at('problems.run') + 2))).toEqual([
      {
        id: 'problems.run',
        title: 'Executar testes',
        group: 'Problemas',
        keywords: ['executar', 'rodar', 'testes', 'casos', 'run'],
      },
      {
        id: 'problems.conclude',
        title: 'Concluir tentativa',
        group: 'Problemas',
        keywords: ['concluir', 'tentativa', 'registrar', 'attempt'],
      },
    ])
  })

  it('go to the list, and show "Novo problema"', async () => {
    await mount()
    expect(runCommand('nav.problems')).toBe(true)
    await expect.poll(() => location.hash).toBe('#/problems')
    await expect.element(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
    expect(runCommand('problems.new')).toBe(true)
    await expect.element(page.getByRole('dialog', { name: 'Novo problema' })).toBeVisible()
  })

  it('offer running and concluding only for the workspace in the focused pane', async () => {
    await mount()
    expect(isAvailable(command('problems.run'))).toBe(false)
    expect(isAvailable(command('problems.conclude'))).toBe(false)

    await openWorkspace()
    await expect.poll(() => statementPane() !== undefined).toBe(true)
    await expect.poll(() => isAvailable(command('problems.run'))).toBe(true)
    // Nothing ran yet: there is no attempt to conclude.
    expect(isAvailable(command('problems.conclude'))).toBe(false)

    // The statement's pane takes the focus: its workspace is no longer the one in focus.
    const statement = statementPane()
    if (statement === undefined) throw new Error('no statement pane')
    statement.focus()
    await expect.poll(() => focusedPaneId()).toBe(statement.getAttribute('data-pane-id'))
    expect(isAvailable(command('problems.run'))).toBe(false)
    expect(isAvailable(command('problems.conclude'))).toBe(false)

    workspacePane()?.focus()
    await expect.poll(() => isAvailable(command('problems.run'))).toBe(true)
  })
})

describe('a problem in a pane', () => {
  it('is titled by its folder, and its header holds the pane’s controls', async () => {
    await mount()
    await openWorkspace()
    await expect.poll(() => panes().length).toBe(2)
    const pane = workspacePane()
    expect(pane?.getAttribute('aria-label')).toBe(`Painel 1 de 2: ${FOLDER}`)
    // The workspace's own header is the pane's: no separate strip above it.
    expect(pane?.querySelector('.app-pane-head')).toBeNull()
    expect(
      pane?.querySelector('.prob-ws-head .prob-ws-chrome [aria-label="Fechar painel"]'),
    ).not.toBeNull()
  })

  it('is titled by its folder while its code arrives, with the pane’s controls', async () => {
    await mount()
    // A second pane, so the pane has controls; the problem opens in it.
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => panes().length).toBe(2)
    const seen: { title: string; controls: boolean }[] = []
    const observer = new MutationObserver(() => {
      const waiting = document.querySelector('.notes-loading')
      const title = waiting?.querySelector('h1')?.textContent ?? null
      if (waiting === null || title === null) return
      const controls =
        waiting.querySelector('.notes-loading-tabs [aria-label="Fechar painel"]') !== null
      seen.push({ title, controls })
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    try {
      await openWorkspace()
    } finally {
      observer.disconnect()
    }
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((entry) => entry.title === FOLDER && entry.controls)).toBe(true)
  })

  it('opens its statement beside once, and the workspace keeps the focus', async () => {
    await mount()
    await openWorkspace()
    await expect.poll(() => panes().length).toBe(2)
    await expect
      .element(page.getByText('Devolva os índices dos dois números que somam o alvo.'))
      .toBeVisible()
    const workspaceId = workspacePane()?.getAttribute('data-pane-id') ?? null
    expect(focusedPaneId()).toBe(workspaceId)
    expect(location.hash).toBe(`#/${DIR}`)

    // Closed, and the problem shown again in the same pane: the statement stays closed.
    const statement = statementPane()?.getAttribute('data-pane-id')
    if (statement === undefined || statement === null) throw new Error('no statement pane')
    const close = statementPane()?.querySelector<HTMLElement>('[aria-label="Fechar painel"]')
    close?.click()
    await expect.poll(() => panes().length).toBe(1)
    location.hash = '#/problems'
    await expect.element(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
    await openWorkspace()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(panes()).toHaveLength(1)
  })

  it('does not open its statement beside when a pane shows it already', async () => {
    await mount()
    location.hash = `#/notes/${STATEMENT}`
    await expect
      .element(page.getByText('Devolva os índices dos dois números que somam o alvo.'))
      .toBeVisible()
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => panes().length).toBe(2)
    await openWorkspace()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(panes()).toHaveLength(2)
  })

  it('does not open its statement beside when it is a tab of its own pane', async () => {
    await mount()
    location.hash = `#/notes/${STATEMENT}`
    await expect
      .element(page.getByText('Devolva os índices dos dois números que somam o alvo.'))
      .toBeVisible()
    // From the statement, its bar leads to the workspace, in the same pane.
    await userEvent.click(page.getByRole('link', { name: 'Abrir a área de trabalho' }))
    await expect.poll(() => document.querySelector('.prob-ws h1')?.textContent).toBe(TITLE)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(panes()).toHaveLength(1)
    // "Abrir enunciado" shows it here, then, in its tab.
    await userEvent.click(page.getByRole('link', { name: /enunciado/iu }))
    await expect
      .element(page.getByText('Devolva os índices dos dois números que somam o alvo.'))
      .toBeVisible()
    expect(panes()).toHaveLength(1)
  })

  it('is shown in one pane only: asked for again, that pane takes the focus', async () => {
    await mount()
    await openWorkspace()
    await expect.poll(() => panes().length).toBe(2)
    const workspaceId = workspacePane()?.getAttribute('data-pane-id') ?? null
    const statement = statementPane()
    if (statement === undefined) throw new Error('no statement pane')
    statement.focus()
    await expect.poll(() => focusedPaneId()).toBe(statement.getAttribute('data-pane-id'))

    // By its address, from the other pane.
    location.hash = `#/${DIR}`
    await expect.poll(() => focusedPaneId()).toBe(workspaceId)
    expect(panes()).toHaveLength(2)
    expect(document.querySelectorAll('.prob-ws')).toHaveLength(1)

    // Beside, from the list in the other pane (a modifier opens beside). The keyboard may have
    // stayed in that pane while the other took the focus: it leaves, then comes back.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    statementPane()?.focus()
    await expect.poll(() => focusedPaneId()).not.toBe(workspaceId)
    location.hash = '#/problems'
    const row = page.getByRole('link', { name: new RegExp(TITLE, 'u') })
    await expect.element(row).toBeVisible()
    await userEvent.click(row, { modifiers: ['Shift'] })
    await expect.poll(() => focusedPaneId()).toBe(workspaceId)
    expect(panes()).toHaveLength(2)
    expect(document.querySelectorAll('.prob-ws')).toHaveLength(1)
  })
})

describe('the areas of the workspace', () => {
  it('start at the sizes kept on the device, and a resize is kept there', async () => {
    const kept = { main: [70, 30], side: [60, 40], stack: [50, 20, 30] }
    const platform = await mount(async (platform) => {
      await platform.local.set('problem-areas', kept)
    })
    await openWorkspace()
    const separator = page.getByRole('separator', { name: /Redimensionar/u }).first()
    await expect.element(separator).toBeVisible()
    const now = Number(separator.element().getAttribute('aria-valuenow'))
    expect([70, 60, 50]).toContain(Math.round(now))

    separator.element().focus()
    await userEvent.keyboard('{ArrowLeft}')
    await userEvent.keyboard('{ArrowUp}')
    await expect.poll(() => platform.local.get('problem-areas')).not.toEqual(kept)
  })
})
