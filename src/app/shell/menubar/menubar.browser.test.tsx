import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { syntheticVault } from '@/vault/testing/synthetic-vault'
import { App } from '@/app/App'
import { GUIDES_KEY } from '@/app/guides/guides'
import { createNavModeState } from '@/app/shell/nav-mode'
import { createSidebarState } from '@/app/shell/sidebar-state'
import { applyThemeToDocument } from '@/app/theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from '@/app/theme/theme'

// The menu bar over a large vault (2,000 notes, 120 courses in categories): opening a menu reads
// nothing (its data was read in the background), so it appears as fast as with an empty vault.

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1440, 900)
  location.hash = '#/'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

const NOTES = 2000
const COURSES = 120

async function mountLarge() {
  const platform = createMemoryPlatform()
  // No guide over the screen: the Home's would start by itself and take the focus (as in App's
  // tests and the end-to-end fixture).
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
  for (const [path, text] of Object.entries(syntheticVault(NOTES).files)) await fs.write(path, text)
  for (let index = 0; index < COURSES; index++) {
    const id = `c${String(index)}`
    await fs.write(
      `courses/${id}/course.md`,
      `---\ntype: course\nid: ${id}\ntitle: Curso ${String(index)}\ncategory: Área ${String(index % 6)}/Tema ${String(index % 4)}\n---\n## M\n\n- [[01-a|Aula]]\n`,
    )
  }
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
      navMode={createNavModeState(platform.local, 'menubar')}
      apple={false}
    />,
  )
}

/** Milliseconds from asking a menu to open (Down on its top item) to its first item on screen. */
async function timeToOpen(name: string, first: RegExp): Promise<number> {
  const trigger = page.getByRole('menubar').getByRole('menuitem', { name })
  trigger.element().focus()
  const started = performance.now()
  await userEvent.keyboard('{ArrowDown}')
  await expect.element(page.getByRole('menu').getByRole('menuitem', { name: first })).toBeVisible()
  const ms = performance.now() - started
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
  return ms
}

describe('the menu bar over a large vault', () => {
  it('opens Notas and Cursos without waiting for the index', { timeout: 120_000 }, async () => {
    await mountLarge()
    const bar = page.getByRole('menubar', { name: 'Áreas' })
    await expect.element(bar, { timeout: 30_000 }).toBeVisible()
    // The background reading has reached the menus: the first category is listed.
    await expect
      .poll(
        async () => {
          await userEvent.hover(bar.getByRole('menuitem', { name: 'Cursos' }))
          const ready = page.getByRole('menu').getByRole('menuitem', { name: /^Área 0/ })
          return ready.query() !== null
        },
        { timeout: 60_000, interval: 500 },
      )
      .toBe(true)
    await userEvent.keyboard('{Escape}')

    const times = {
      cursos: await timeToOpen('Cursos', /^Área 0/),
      notas: await timeToOpen('Notas', /^notas/),
    }
    console.info(`menu bar, ${String(NOTES)} notes: opening ms`, JSON.stringify(times))
    // An open is a render, not a read: well under a frame budget's worth of waiting per menu.
    expect(times.cursos).toBeLessThan(400)
    expect(times.notas).toBeLessThan(400)
  })
})
