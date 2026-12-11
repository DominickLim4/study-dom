import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache, createVault, type IndexedTask } from '@/vault'
import type { AnyModule } from '@/kernel'
import { App } from '@/app/App'
import { useDayTasks } from '@/app/day-tasks'
import { GUIDES_KEY } from '@/app/guides/guides'
import { APP_MODULES, startModules } from '@/app/modules'
import { createProbeModule } from '@/app/testing/probe-module'
import { probeDayTasks } from '@/app/testing/probe-slots'
import { applyThemeToDocument } from '@/app/theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from '@/app/theme/theme'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'

// The day's tasks (`dayTasksSlot`, key 'today'): what the shell shows of the tasks outside their
// area. Início draws the capture and the list a module gives and leads "Todas as tarefas" to its
// place; the strip of the Atenção mode ticks through its `toggle`.

let root: Root | undefined
let session: Session | undefined
let stop: (() => void) | undefined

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
  stop?.()
  stop = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(modules: readonly AnyModule[]): Promise<void> {
  stop = startModules(modules)
  const platform = createMemoryPlatform()
  await platform.local.set(GUIDES_KEY, 'off')
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('no vault storage')
  await createVault(fs)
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
      navMode={createNavModeState(platform.local, 'sidebar')}
      apple={false}
    />,
  )
}

const task: IndexedTask = {
  path: 'notes/Plano.md',
  title: 'Plano',
  stat: { size: 20, mtime: 1 },
  line: 0,
  raw: '- [ ] estudar heaps',
  checked: false,
  text: 'estudar heaps',
  depth: 0,
}

describe('the day’s tasks a module gives', () => {
  it('are drawn in "Para hoje" on Início, and "Todas as tarefas" leads to its place', async () => {
    await mount([
      ...APP_MODULES.filter((definition) => definition.id !== 'tasks'),
      createProbeModule({ dayTasks: probeDayTasks([]) }),
    ])
    const block = page.getByRole('region', { name: 'Para hoje' })
    await expect.element(block.getByText('Captura da sonda')).toBeVisible()
    await expect.element(block.getByText('Lista da sonda')).toBeVisible()
    const all = block.getByRole('link', { name: 'Todas as tarefas' })
    expect(all.element().getAttribute('href')).toBe('#/sonda')
  })

  it('are left out of Início when no module gives them, as with Tarefas hidden', async () => {
    await mount(APP_MODULES.filter((definition) => definition.id !== 'tasks'))
    await expect.element(page.getByRole('region', { name: 'Continuar' })).toBeVisible()
    expect(page.getByRole('region', { name: 'Para hoje' }).elements()).toHaveLength(0)
    expect(document.querySelector('[data-tour="home-today"]')).toBeNull()
  })

  it('are what the shell reads, and their `toggle` ticks by the module', async () => {
    const toggled: { task: IndexedTask; checked: boolean }[] = []
    stop = startModules([
      ...APP_MODULES.filter((definition) => definition.id !== 'tasks'),
      createProbeModule({ dayTasks: probeDayTasks(toggled) }),
    ])
    let read: ReturnType<typeof useDayTasks> | undefined
    function Reader() {
      read = useDayTasks()
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    root.render(<Reader />)
    await expect.poll(() => read).not.toBeUndefined()
    expect(await read?.toggle(task, true)).toBe(true)
    expect(toggled).toEqual([{ task, checked: true }])
    root.unmount()
    stop()

    stop = startModules(APP_MODULES.filter((definition) => definition.id !== 'tasks'))
    read = undefined
    root = createRoot(container)
    root.render(<Reader />)
    await expect.poll(() => read).toBeNull()
  })
})
