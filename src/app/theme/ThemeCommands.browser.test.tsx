import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore, VaultFS } from '@/platform/types'
import { SessionProvider, createSession } from '@/session'
import { SETTINGS_PATH, createVault } from '@/vault'
import { CustomThemesSync } from './ThemeCommands'
import { ThemeProvider } from './ThemeContext'
import {
  THEME_KEY,
  createThemeController,
  customThemeKey,
  type ThemeController,
  type ThemeKey,
  type ThemeSetting,
} from './theme'

// The vault's created themes handed to the theme controller as the settings file is read and
// changes, over a real session and the device's own storage.

const ID = '01JFMATCHA00000000000000'
const KEY = customThemeKey(ID)
const SETTINGS = JSON.stringify({
  themes: {
    items: [
      {
        id: ID,
        name: 'Matcha',
        scheme: 'light',
        paper: '#f1f4e6',
        accent: '#4f7a3a',
        fonts: { interface: null, titles: null, text: null },
      },
    ],
  },
})
const CHOSEN: ThemeSetting = { choice: KEY, light: KEY, dark: 'dark' }

const roots: Root[] = []
const controllers: ThemeController[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  for (const controller of controllers.splice(0)) controller.dispose()
  document.body.replaceChildren()
})

async function mount(): Promise<{
  fs: VaultFS
  local: LocalStore
  shown: () => ThemeKey
}> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 2, 12)))
  await fs.write(SETTINGS_PATH, SETTINGS)
  await platform.local.set(THEME_KEY, CHOSEN)
  const session = createSession(platform, { save: () => undefined })
  await session.open()
  const controller = createThemeController(
    { local: platform.local, systemQuery: null, apply: () => undefined },
    CHOSEN,
  )
  controllers.push(controller)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      <ThemeProvider controller={controller}>
        <CustomThemesSync />
      </ThemeProvider>
    </SessionProvider>,
  )
  return { fs, local: platform.local, shown: () => controller.getSnapshot().theme }
}

describe('created themes from the vault', () => {
  it('keeps the chosen created theme when the settings file is gone for a moment', async () => {
    const { fs, local, shown } = await mount()
    await expect.poll(shown, { timeout: 5000 }).toBe(KEY)

    // A sync that deletes the file and writes it again.
    await fs.remove(SETTINGS_PATH)
    await expect.poll(shown, { timeout: 5000 }).toBe('light')
    // The light theme is shown for now; the device's choice is not changed.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await local.get(THEME_KEY)).toEqual(CHOSEN)

    await fs.write(SETTINGS_PATH, SETTINGS)
    await expect.poll(shown, { timeout: 5000 }).toBe(KEY)
    expect(await local.get(THEME_KEY)).toEqual(CHOSEN)
  })

  it('falls back for good when the file says the theme is gone', async () => {
    const { fs, local, shown } = await mount()
    await expect.poll(shown, { timeout: 5000 }).toBe(KEY)

    await fs.write(SETTINGS_PATH, JSON.stringify({ themes: { items: [] } }))
    await expect.poll(shown, { timeout: 5000 }).toBe('light')
    await expect
      .poll(() => local.get(THEME_KEY), { timeout: 5000 })
      .toEqual({ choice: 'light', light: 'light', dark: 'dark' })
  })
})
