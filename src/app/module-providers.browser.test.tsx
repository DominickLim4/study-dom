import { createContext, useContext, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { defineModule, installModules, isAvailable, type AnyModule, type Command } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, createVault } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { APP_MODULES, RESERVED_NAMES, startModules } from './modules'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'
import { createProbeModule } from './testing/probe-module'

// A module's provider, in the real app: mounted around the shell while a vault is open, it holds
// state the module's screen and commands read. The probe ("sonda") keeps a count; its declared
// command adds to it and the command it registers while the count is above zero sets it back.

let root: Root | undefined
const undo: (() => void)[] = []

beforeEach(async () => {
  await page.viewport(1440, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  for (const step of undo.splice(0).reverse()) step()
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function mount(modules: readonly AnyModule[], hash = '#/'): Promise<void> {
  undo.push(startModules(modules))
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
  location.hash = hash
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
}

/** Opens the palette by its button and searches; the caller picks an option or presses Escape. */
async function paletteFinds(query: string) {
  await page.getByRole('button', { name: /Buscar comando ou nota/u }).click()
  const palette = page.getByRole('dialog')
  await userEvent.keyboard(query)
  await expect.element(palette.getByText(`Criar nota “${query}”`)).toBeVisible()
  return palette
}

const count = () => page.getByText(/^Contagem \d+$/u)

describe('a module’s provider', () => {
  it('holds the state its declared command changes and its screen shows', async () => {
    const probe = createProbeModule()
    const add = probe.commands?.find((command) => command.id === 'sonda.contar')
    if (add === undefined) throw new Error('the probe declares no "sonda.contar"')
    // Only offered with the provider mounted.
    expect(isAvailable(add as unknown as Command)).toBe(false)

    await mount([...APP_MODULES, probe], '#/sonda')
    await expect.element(count()).toHaveTextContent('Contagem 0')
    expect(isAvailable(add as unknown as Command)).toBe(true)

    const palette = await paletteFinds('Contar na sonda')
    await palette.getByRole('option', { name: 'Contar na sonda', exact: true }).click()
    await expect.element(count()).toHaveTextContent('Contagem 1')
  })

  it('offers the command it registers only while its state calls for it', async () => {
    await mount([...APP_MODULES, createProbeModule()], '#/sonda')
    await expect.element(count()).toHaveTextContent('Contagem 0')

    let palette = await paletteFinds('sonda')
    await expect.element(palette.getByText('Contar na sonda')).toBeVisible()
    await expect.element(palette.getByText('Zerar a sonda')).not.toBeInTheDocument()
    await palette.getByRole('option', { name: 'Contar na sonda', exact: true }).click()
    await expect.element(count()).toHaveTextContent('Contagem 1')

    palette = await paletteFinds('sonda')
    await palette.getByRole('option', { name: 'Zerar a sonda', exact: true }).click()
    await expect.element(count()).toHaveTextContent('Contagem 0')

    palette = await paletteFinds('sonda')
    await expect.element(palette.getByText('Contar na sonda')).toBeVisible()
    await expect.element(palette.getByText('Zerar a sonda')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
  })

  it('mounts in list order, so a provider reads the one it needs', async () => {
    const Outer = createContext<string | null>(null)
    const outer = defineModule({
      id: 'fora',
      label: 'Fora',
      provider: {
        Provider: ({ children }: { children: ReactNode }) => (
          <Outer value="o de fora">{children}</Outer>
        ),
      },
    })
    function InnerProvider({ children }: { children: ReactNode }) {
      const read = useContext(Outer)
      return (
        <>
          <output aria-label="Dentro">{read ?? 'nada de fora'}</output>
          {children}
        </>
      )
    }
    const inner = defineModule({
      id: 'dentro',
      label: 'Dentro',
      provider: { Provider: InnerProvider, needs: ['fora'] },
    })

    await mount([...APP_MODULES, outer, inner])

    await expect
      .element(page.getByRole('status', { name: 'Dentro' }))
      .toHaveTextContent('o de fora')
    await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  })

  it('keeps the shell and its state when the modules change but the providers do not', async () => {
    const probe = createProbeModule()
    await mount([...APP_MODULES, probe], '#/sonda')
    await expect.element(count()).toHaveTextContent('Contagem 0')
    const palette = await paletteFinds('Contar na sonda')
    await palette.getByRole('option', { name: 'Contar na sonda', exact: true }).click()
    await expect.element(count()).toHaveTextContent('Contagem 1')
    const shell = document.querySelector('.app-sidebar')
    expect(shell).not.toBeNull()

    const quiet = defineModule({ id: 'quieto', label: 'Quieto' })
    undo.push(installModules([...APP_MODULES, probe, quiet], RESERVED_NAMES))

    await expect.element(count()).toHaveTextContent('Contagem 1')
    expect(document.querySelector('.app-sidebar')).toBe(shell)
  })

  it('shows the app’s error screen when it fails to mount', async () => {
    const broken = defineModule({
      id: 'quebrado',
      label: 'Quebrado',
      provider: {
        Provider: () => {
          throw new Error('the provider broke')
        },
      },
    })

    await mount([...APP_MODULES, broken])

    await expect
      .element(page.getByRole('alert').getByRole('heading', { name: 'Esta tela falhou' }))
      .toBeVisible()
    await expect
      .element(page.getByRole('alert').getByText('Error: the provider broke'))
      .toBeInTheDocument()
  })
})
