import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { AnyModule } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createSession } from '@/session'
import { TAB } from '@/ui/testing/keys'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { APP_MODULES, startModules } from './modules'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'
import { createProbeModule } from './testing/probe-module'

// Rows a module adds to Configurações, in the real app: the probe ("sonda") declares two, each
// with its own control loaded on demand. Without the probe the settings are what they were.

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

async function mount(modules: readonly AnyModule[] = APP_MODULES) {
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
}

/** The titles of the section's rows (each row's h2), in the order they are drawn. */
const rowTitles = () =>
  [...document.querySelectorAll('.settings h2')].map((heading) => heading.textContent)

const SECTION_LABELS = {
  aparencia: 'Aparência',
  acessibilidade: 'Acessibilidade',
  revisao: 'Revisão',
  musica: 'Música',
  dados: 'Dados',
  sobre: 'Sobre',
} as const
type Section = keyof typeof SECTION_LABELS

/** Opens a section and waits for its title, so what follows reads that section. */
async function openSection(section: Section) {
  location.hash = `#/configuracoes/${section}`
  await expect
    .element(page.getByRole('heading', { level: 1, name: SECTION_LABELS[section] }))
    .toBeVisible()
}

describe('Configurações without modules that add rows', () => {
  // Fixed from the screen before rows could come from modules: each section's titles, in order.
  const TODAY: Record<Section, readonly string[]> = {
    aparencia: [
      'Tema',
      'Seus temas',
      'Claro e escuro do sistema',
      'Navegação',
      'Áreas do app',
      'Fontes das notas',
    ],
    acessibilidade: ['Apoio à atenção (TDAH)', 'Leitura e visão', 'Guias'],
    revisao: ['Ritmo da revisão', 'Aulas'],
    musica: ['Player de música', 'Minhas músicas', 'Contas'],
    dados: [
      'Cópia de segurança',
      'Saúde dos dados',
      'Onde ficam',
      'Uso',
      'Detalhes técnicos',
      'Uso offline',
    ],
    sobre: ['Versão', 'Privacidade'],
  }

  it('shows each section’s rows as before', async () => {
    await mount()

    for (const section of Object.keys(SECTION_LABELS) as Section[]) {
      await openSection(section)
      await expect.poll(rowTitles).toEqual(TODAY[section])
    }
  })
})

describe('Configurações with a module that adds rows', () => {
  it('puts the row at its order among the section’s own, with its title, text and control', async () => {
    await mount([...APP_MODULES, createProbeModule()])

    await openSection('acessibilidade')
    await expect
      .poll(rowTitles)
      .toEqual(['Apoio à atenção (TDAH)', 'Aviso da sonda', 'Leitura e visão', 'Guias'])
    const row = page.getByRole('region', { name: 'Aviso da sonda' })
    await expect.element(row.getByText('Uma linha da sonda em Acessibilidade.')).toBeVisible()
    const control = row.getByRole('checkbox', { name: 'Ligar a sonda' })
    await expect.element(control).not.toBeChecked()
    await userEvent.click(control)
    await expect.element(control).toBeChecked()
  })

  it('puts the row after what the section already has', async () => {
    await mount([...APP_MODULES, createProbeModule()])

    await openSection('dados')
    await expect
      .poll(rowTitles)
      .toEqual([
        'Cópia de segurança',
        'Saúde dos dados',
        'Onde ficam',
        'Uso',
        'Detalhes técnicos',
        'Uso offline',
        'Cópia da sonda',
      ])
    await expect
      .element(
        page
          .getByRole('region', { name: 'Cópia da sonda' })
          .getByRole('checkbox', { name: 'Ligar a sonda' }),
      )
      .toBeVisible()
  })

  it('says when the control did not load, and loads it on "Tentar de novo"', async () => {
    let tries = 0
    const base = createProbeModule()
    const probe: AnyModule = {
      ...base,
      settings: (base.settings ?? []).map((row) => ({
        ...row,
        load: () => {
          tries += 1
          return tries === 1 ? Promise.reject(new Error('offline')) : row.load()
        },
      })),
    }
    await mount([...APP_MODULES, probe])

    await openSection('acessibilidade')
    const row = page.getByRole('region', { name: 'Aviso da sonda' })
    await expect
      .element(row.getByRole('alert'))
      .toHaveTextContent(
        'Não foi possível carregar esta configuração. Confira a conexão e tente de novo.',
      )
    // From the keyboard (WebKit does not focus a button on a click).
    const retry = row.getByRole('button', { name: 'Tentar de novo' })
    ;(retry.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')

    const control = row.getByRole('checkbox', { name: 'Ligar a sonda' })
    await expect.element(control).toBeVisible()
    expect(row.getByRole('alert').query()).toBeNull()
    expect(tries).toBe(2)
    // The keyboard stays in the row instead of falling back to the start of the page, and Tab
    // goes on to the control.
    expect(row.element().contains(document.activeElement)).toBe(true)
    await userEvent.keyboard(TAB)
    await expect.element(control).toHaveFocus()
  })
})
