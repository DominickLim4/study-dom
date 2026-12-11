import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { focusedPlace, go, runCommand, type AnyModule } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { Platform } from '@/platform/types'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { startModules } from './modules'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'
import { createProbeModule } from './testing/probe-module'

// A module's route in the real app: the probe ("sonda") installed as a module would be, its screen
// loaded on demand into a pane, its address read and written by the module.

let root: Root | undefined
let stop: (() => void) | undefined

beforeEach(async () => {
  await page.viewport(1280, 800)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  stop?.()
  stop = undefined
  document.body.replaceChildren()
})

async function mount(probe: AnyModule = createProbeModule()): Promise<Platform> {
  stop = startModules([probe])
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
  return platform
}

const heading = () => page.getByRole('heading', { level: 1, name: 'Sonda' })

describe('a module’s route', () => {
  it('shows the module’s screen at its address, with its path and the part after "?"', async () => {
    await mount()

    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    expect(document.querySelector('.app-sheet')?.getAttribute('data-route')).toBe('sonda')

    location.hash = '#/sonda/item/A%20b?aba=detalhe'
    await expect.element(page.getByText('Item A b, aba detalhe')).toBeVisible()
    expect(location.hash).toBe('#/sonda/item/A%20b?aba=detalhe')
  })

  it('puts an address the module does not understand in its right form', async () => {
    await mount()

    location.hash = '#/sonda/nada/x?aba=outra'
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    await expect.poll(() => location.hash).toBe('#/sonda')
  })

  it('says when the screen did not load, and loads it on "Tentar de novo"', async () => {
    let tries = 0
    const probe = createProbeModule({
      load: () => {
        tries += 1
        if (tries === 1) return Promise.reject(new Error('offline'))
        return import('./testing/probe-screen').then((module) => ({ Screen: module.ProbeScreen }))
      },
    })
    await mount(probe)

    location.hash = '#/sonda'
    await expect.element(page.getByText('A sonda não carregou.')).toBeVisible()
    await expect.element(heading()).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tentar de novo' }))

    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    expect(tries).toBe(2)
  })

  it('moves the screen’s own pane with usePane().go, not the focused one', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()

    // A second pane beside takes the focus (and the address).
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => document.querySelectorAll('[data-pane-id]').length).toBe(2)
    await expect.poll(() => location.hash).toBe('#/notes?recentes')

    // A click that does not focus the probe's pane (no pointer down, no focus).
    const open = page.getByRole('button', { name: 'Abrir o item B' })
    await expect.element(open).toBeVisible()
    open.element().dispatchEvent(new MouseEvent('click', { bubbles: true }))

    await expect.element(page.getByText('Item B, aba detalhe')).toBeVisible()
    expect(location.hash).toBe('#/notes?recentes')
  })

  it('opens a place beside with usePane().go(…, { beside }), leaving its own pane as it is', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Abrir o item C ao lado' }))

    await expect.poll(() => document.querySelectorAll('[data-pane-id]').length).toBe(2)
    await expect.element(page.getByText('Item C, aba resumo')).toBeVisible()
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
  })

  it('keeps a value on the device through the module host, and reads it back', async () => {
    const platform = await mount()
    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Guardar no aparelho' }))

    await expect.element(page.getByText('No aparelho: guardado')).toBeVisible()
    expect(await platform.local.get('sonda-nota')).toBe('guardado')
  })

  it('moves the focused pane with go, and tells which place it shows', async () => {
    await mount()

    go({ name: 'module', module: 'sonda', path: ['item', 'C'] })
    await expect.element(page.getByText('Item C, aba resumo')).toBeVisible()
    expect(location.hash).toBe('#/sonda/item/C')
    expect(focusedPlace()).toEqual({
      name: 'module',
      module: 'sonda',
      path: ['item', 'C'],
      query: '',
    })
  })

  it('gives the screen the notes’ Markdown reader, on demand, and the built-in theme shown', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()
    await expect.element(page.getByText('Tema embutido: light')).toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Ler Markdown' }))
    await expect.element(page.getByText('Markdown lido: heading, paragraph')).toBeVisible()
  })

  it('lets the screen speak on the app’s status line', async () => {
    await mount()
    location.hash = '#/sonda'

    await userEvent.click(page.getByRole('button', { name: 'Falar' }))
    await expect.element(page.getByText('A sonda falou.')).toBeVisible()
  })
})
