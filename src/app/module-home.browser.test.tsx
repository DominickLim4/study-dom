import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { AnyModule } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { SETTINGS_PATH, createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { APP_MODULES, startModules } from './modules'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'
import { createProbeModule } from './testing/probe-module'

// Blocks a module adds to Início, in the real app: the probe ("sonda") declares one, its content
// loaded on demand. Without the probe Início is what it was.

let root: Root | undefined
let stop: (() => void) | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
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

async function mount(modules: readonly AnyModule[] = APP_MODULES): Promise<Session> {
  stop = startModules(modules)
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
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
  const sidebar = createSidebarState(platform.local, false)
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App platform={platform} session={session} theme={theme} sidebar={sidebar} apple={false} />,
  )
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  return session
}

/** Início's rows, top to bottom, each as the classes of its blocks. */
const blockRows = () =>
  [...document.querySelectorAll('.home-blocks .home-row')].map((row) =>
    [...row.children].map((block) => block.className),
  )

/** The names of Início's panels, top to bottom. */
const regions = () =>
  [...document.querySelectorAll('.home-blocks .ui-panel[aria-labelledby]')].map(
    (section) =>
      document.getElementById(section.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
  )

async function storedBlocks(session: Session): Promise<unknown> {
  const fs = session.vaultFs()
  if (fs === null) return null
  const text = (await fs.readText(SETTINGS_PATH)).text
  return (JSON.parse(text) as { home?: { blocks?: unknown } }).home?.blocks
}

const TODAY_ROWS = [
  ['home-study-now'],
  ['first-steps'],
  ['home-study'],
  ['ui-panel home-today', 'ui-panel home-continue'],
  ['home-close'],
]

const probeBlock = () => page.getByRole('region', { name: 'Resumo da sonda' })

async function openArranger() {
  await page.getByRole('button', { name: 'Organizar Início' }).click()
  const panel = page.getByRole('region', { name: 'Organizar Início' })
  await expect.element(panel.getByRole('heading', { name: 'Organizar Início' })).toHaveFocus()
  return panel
}

/** Moves a block up in "Organizar Início" from the keyboard on its handle. */
async function moveUp(panel: ReturnType<typeof page.getByRole>, handle: RegExp, times: number) {
  const button = panel.getByRole('button', { name: handle })
  await expect.element(button).toBeVisible()
  button.element().focus()
  for (let step = 0; step < times; step++) await userEvent.keyboard('{ArrowUp}')
}

describe('Início without modules that add blocks', () => {
  it('shows the blocks it showed before, in the same order', async () => {
    await mount()

    await expect.poll(blockRows).toEqual(TODAY_ROWS)
  })
})

describe('Início with a module that adds a block', () => {
  it('puts the block at its order, between the blocks at 30 and 40, on a row of its own', async () => {
    await mount([...APP_MODULES, createProbeModule()])

    await expect.element(probeBlock().getByText('A sonda resumiu o dia.')).toBeVisible()
    await expect
      .poll(blockRows)
      .toEqual([
        ['home-study-now'],
        ['first-steps'],
        ['home-study'],
        ['ui-panel home-module'],
        ['ui-panel home-today', 'ui-panel home-continue'],
        ['home-close'],
      ])
  })

  it('is listed by name in "Organizar Início", hides from there, and the choice is kept', async () => {
    const session = await mount([...APP_MODULES, createProbeModule()])
    await expect.poll(regions).toEqual(['Resumo da sonda', 'Para hoje', 'Continuar'])

    const panel = await openArranger()
    const toggle = panel.getByRole('switch', { name: 'Resumo da sonda' })
    await expect.element(toggle).toBeChecked()
    // Like the app's own blocks, a line under its name: where it comes from.
    await expect
      .element(
        panel.getByText(
          'Vem de Sonda. Sai do Início enquanto a área Sonda estiver oculta na navegação.',
        ),
      )
      .toBeVisible()
    await toggle.click()
    await expect.element(toggle).not.toBeChecked()
    await expect
      .poll(() => storedBlocks(session))
      .toEqual([
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'sonda-resumo', hidden: true },
        { id: 'today' },
        { id: 'continue' },
        { id: 'close-day' },
      ])
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect.poll(regions).toEqual(['Para hoje', 'Continuar'])

    // "Restaurar o padrão" knows the module's block too.
    await openArranger()
    await panel.getByRole('button', { name: 'Restaurar o padrão' }).click()
    await expect.element(toggle).toBeChecked()
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect.poll(regions).toEqual(['Resumo da sonda', 'Para hoje', 'Continuar'])
  })

  it('keeps its place in the vault while the module is away, and comes back as it was left', async () => {
    const probe = createProbeModule()
    const session = await mount([...APP_MODULES, probe])
    await expect.element(probeBlock()).toBeVisible()

    let panel = await openArranger()
    await moveUp(panel, /^Resumo da sonda, 4 de 7: mover/u, 3)
    await expect.element(panel.getByText('Resumo da sonda agora é 1 de 7.')).toBeInTheDocument()
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect.poll(regions).toEqual(['Resumo da sonda', 'Para hoje', 'Continuar'])
    await expect
      .poll(() => storedBlocks(session))
      .toEqual([
        { id: 'sonda-resumo' },
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'today' },
        { id: 'continue' },
        { id: 'close-day' },
      ])

    // The module goes away: its block too, but not its entry.
    stop?.()
    stop = undefined
    await expect.poll(regions).toEqual(['Para hoje', 'Continuar'])
    panel = await openArranger()
    await expect
      .element(panel.getByRole('switch', { name: 'Resumo da sonda' }))
      .not.toBeInTheDocument()
    await moveUp(panel, /^Continuar, 5 de 6: mover/u, 1)
    await expect.element(panel.getByText('Continuar agora é 4 de 6.')).toBeInTheDocument()
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect
      .poll(() => storedBlocks(session))
      .toEqual([
        { id: 'sonda-resumo' },
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'continue' },
        { id: 'today' },
        { id: 'close-day' },
      ])

    // Back again, where it was left.
    stop = startModules([...APP_MODULES, probe])
    await expect.poll(regions).toEqual(['Resumo da sonda', 'Continuar', 'Para hoje'])
  })

  it('goes away while the module’s area is hidden from the navigation', async () => {
    await mount([...APP_MODULES, createProbeModule()])
    await expect.element(probeBlock()).toBeVisible()

    const sidebar = page.getByRole('navigation', { name: 'Principal' })
    await sidebar.getByRole('link', { name: 'Sonda' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Ocultar Sonda' }).click()
    await expect.element(sidebar.getByRole('link', { name: 'Sonda' })).not.toBeInTheDocument()

    location.hash = '#/'
    await expect.element(page.getByRole('region', { name: 'Continuar' })).toBeVisible()
    await expect.poll(regions).toEqual(['Para hoje', 'Continuar'])
  })

  it('says when the block did not load, and loads it on "Tentar de novo"', async () => {
    let tries = 0
    const base = createProbeModule()
    const probe: AnyModule = {
      ...base,
      home: (base.home ?? []).map((block) => ({
        ...block,
        load: () => {
          tries += 1
          return tries === 1 ? Promise.reject(new Error('offline')) : block.load()
        },
      })),
    }
    await mount([...APP_MODULES, probe])

    await expect
      .element(probeBlock().getByRole('alert'))
      .toHaveTextContent('Não foi possível carregar este bloco. Confira a conexão e tente de novo.')
    // From the keyboard (WebKit does not focus a button on a click).
    const retry = probeBlock().getByRole('button', { name: 'Tentar de novo' })
    ;(retry.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')

    await expect.element(probeBlock().getByText('A sonda resumiu o dia.')).toBeVisible()
    expect(probeBlock().getByRole('alert').query()).toBeNull()
    expect(tries).toBe(2)
    // The keyboard stays in the block instead of falling back to the start of the page.
    expect(probeBlock().element().contains(document.activeElement)).toBe(true)
  })
})
