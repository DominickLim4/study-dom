import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { SETTINGS_PATH, createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// "Organizar Início" in the app: shown and hidden blocks, the order changed by the keyboard alone,
// "Restaurar o padrão", and the choice kept in the vault's settings (`home.blocks`).

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(settings?: unknown): Promise<Session> {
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
  document.body.append(container)
  root = createRoot(container)
  await session.open()
  root.render(
    <App platform={platform} session={session} theme={theme} sidebar={sidebar} apple={false} />,
  )
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  if (settings !== undefined) {
    await session.vaultFs()?.write(SETTINGS_PATH, JSON.stringify(settings))
  }
  return session
}

async function storedBlocks(session: Session): Promise<unknown> {
  const fs = session.vaultFs()
  if (fs === null) return null
  const text = (await fs.readText(SETTINGS_PATH)).text
  return (JSON.parse(text) as { home?: { blocks?: unknown } }).home?.blocks
}

/** The names of Início's panels, top to bottom. */
function regions(): string[] {
  return [...document.querySelectorAll('.home-blocks .ui-panel[aria-labelledby]')].map(
    (section) =>
      document.getElementById(section.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
  )
}

describe('Organizar Início', () => {
  it('reorders the blocks by the keyboard, says each move, and keeps the order in the vault', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    const session = await mount()
    await expect.poll(regions).toEqual(['Para hoje', 'Continuar'])

    const open = page.getByRole('button', { name: 'Organizar Início' })
    await open.click()
    const panel = page.getByRole('region', { name: 'Organizar Início' })
    await expect.element(panel.getByRole('heading', { name: 'Organizar Início' })).toHaveFocus()

    // The keyboard on the handle (a click does not focus a button in WebKit on macOS).
    const handle = panel.getByRole('button', { name: /^Continuar, 5 de 6: mover/u })
    await expect.element(handle).toBeVisible()
    handle.element().focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(panel.getByText('Continuar agora é 4 de 6.')).toBeInTheDocument()
    await expect
      .element(panel.getByRole('button', { name: /^Continuar, 4 de 6: mover/u }))
      .toHaveFocus()

    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect.element(open).toHaveFocus()
    await expect.poll(regions).toEqual(['Continuar', 'Para hoje'])
    await expect
      .poll(() => storedBlocks(session))
      .toEqual([
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'continue' },
        { id: 'today' },
        { id: 'close-day' },
      ])
  })

  it('hides a block, and brings everything back with "Restaurar o padrão"', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    await mount()
    await page.getByRole('button', { name: 'Organizar Início' }).click()
    const panel = page.getByRole('region', { name: 'Organizar Início' })
    await panel.getByRole('switch', { name: 'Para hoje' }).click()
    await expect.element(panel.getByRole('switch', { name: 'Para hoje' })).not.toBeChecked()
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect.poll(regions).toEqual(['Continuar'])

    await page.getByRole('button', { name: 'Organizar Início' }).click()
    await panel.getByRole('button', { name: 'Restaurar o padrão' }).click()
    await expect.element(panel.getByRole('switch', { name: 'Para hoje' })).toBeChecked()
    await userEvent.keyboard('{Escape}')
    await expect.poll(regions).toEqual(['Para hoje', 'Continuar'])
  })

  it('keeps a block it does not know in its place in the vault, and does not show it', async () => {
    document.documentElement.dataset['motion'] = 'reduce'
    const session = await mount({
      home: { blocks: [{ id: 'weather' }, { id: 'continue' }, { id: 'today', hidden: true }] },
    })
    await expect.poll(regions).toEqual(['Continuar'])
    await page.getByRole('button', { name: 'Organizar Início' }).click()
    const panel = page.getByRole('region', { name: 'Organizar Início' })
    await panel.getByRole('switch', { name: 'Para hoje' }).click()
    await expect
      .poll(() => storedBlocks(session))
      .toEqual([
        { id: 'weather' },
        { id: 'study-now' },
        { id: 'first-steps' },
        { id: 'retention' },
        { id: 'continue' },
        // New to that list, it comes after the block before it by default ("Continuar").
        { id: 'close-day' },
        { id: 'today' },
      ])
  })
})
