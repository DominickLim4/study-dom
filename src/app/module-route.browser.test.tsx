import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { focusedPlace, go, runCommand, type AnyModule } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { Platform } from '@/platform/types'
import { createSession, type Session } from '@/session'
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
let session: Session | undefined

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
  const opened = createSession(platform, {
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
  session = opened
  await opened.open()
  root.render(
    <App platform={platform} session={opened} theme={theme} sidebar={sidebar} apple={false} />,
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

  it('keeps one screen mounted across places with the same `screen`, and mounts another', async () => {
    await mount()
    location.hash = '#/sonda/item/A'
    await expect.element(page.getByText('Item A, aba resumo')).toBeVisible()
    const screen = document.querySelector('.probe')
    expect(screen).not.toBeNull()
    page.getByRole('button', { name: 'Falar' }).element().focus()

    // Another tab of the same item: the same screen, the keyboard where it was.
    location.hash = '#/sonda/item/A?aba=detalhe'
    await expect.element(page.getByText('Item A, aba detalhe')).toBeVisible()
    expect(document.querySelector('.probe')).toBe(screen)
    await expect.element(page.getByRole('button', { name: 'Falar' })).toHaveFocus()

    // Another item: a new screen.
    location.hash = '#/sonda/item/B'
    await expect.element(page.getByText('Item B, aba resumo')).toBeVisible()
    expect(document.querySelector('.probe')).not.toBe(screen)
  })

  it('opens a note with the caret on a line, by its pane and by the focused one', async () => {
    await mount()
    const fs = session?.vaultFs()
    if (fs === null || fs === undefined) throw new Error('no vault')
    await fs.write('sonda/Tarefas.md', '- [ ] primeira\n- [ ] segunda\n')
    const editor = page.getByRole('textbox', { name: /^Texto da nota/u })
    const caretIn = () => {
      const node = window.getSelection()?.anchorNode
      return (node instanceof Element ? node : node?.parentElement)?.closest('li p')?.textContent
    }

    for (const button of ['Abrir a nota na linha 1', 'Ir à nota na linha 1']) {
      location.hash = '#/sonda'
      await expect.element(heading()).toBeVisible()
      await userEvent.click(page.getByRole('button', { name: button }))
      await expect.element(editor).toHaveFocus()
      expect(location.hash).toBe('#/notes/sonda/Tarefas.md')
      await expect.poll(caretIn).toBe('segunda')
    }
  })

  it('gives the screen’s title the keyboard its waiting screen’s title had', async () => {
    let arrive: () => void = () => undefined
    const probe = createProbeModule({
      load: () =>
        new Promise<void>((resolve) => {
          arrive = resolve
        }).then(() =>
          import('./testing/probe-screen').then((module) => ({ Screen: module.ProbeScreen })),
        ),
    })
    await mount(probe)

    location.hash = '#/sonda'
    await expect.element(page.getByText('Carregando a sonda…')).toBeVisible()
    await expect.element(heading()).toHaveFocus()
    arrive()

    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    await expect.element(heading()).toHaveFocus()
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

  it('goes to a course, and to a section of its outline beside it, by place', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(heading()).toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Abrir a seção do curso ao lado' }))
    await expect.poll(() => document.querySelectorAll('[data-pane-id]').length).toBe(2)
    await expect.poll(() => location.hash).toBe('#/courses/Python?modulo=Fun%C3%A7%C3%B5es')

    // The probe's own pane, from there, goes to the course itself. Focusing the button gives its
    // pane the focus back (a click on a button in WebKit leaves the DOM focus on the pane itself,
    // so focusing the pane would change nothing).
    const toCourse = page.getByRole('button', { name: 'Ir ao curso' })
    ;(toCourse.element() as HTMLElement).focus()
    await expect.poll(() => location.hash).toBe('#/sonda')
    await userEvent.click(toCourse)
    await expect.poll(() => location.hash).toBe('#/courses/Python')
    expect(document.querySelectorAll('[data-pane-id]')).toHaveLength(2)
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

const panes = () => [...document.querySelectorAll<HTMLElement>('[data-pane-id]')]

/** The pane whose text holds `text`. */
function paneWith(text: string): HTMLElement {
  const found = panes().find((pane) => pane.textContent.includes(text))
  if (found === undefined) throw new Error(`no pane with ${text}`)
  return found
}

const focusedPane = () =>
  panes()
    .find((pane) => pane.hasAttribute('data-focused'))
    ?.getAttribute('data-pane-id') ?? null

/**
 * A second pane beside the first, which takes the focus (and the address: the recent notes). The
 * keyboard follows it at the next frame; the test waits for that frame, or a frame that comes late
 * would give the focus back to this pane after the test moved it.
 */
async function secondPane(): Promise<void> {
  expect(runCommand('panes.new')).toBe(true)
  await expect.poll(() => panes().length).toBe(2)
  await expect.poll(() => location.hash.startsWith('#/notes')).toBe(true)
  await new Promise((resolve) => requestAnimationFrame(resolve))
}

describe('a module’s place in a pane', () => {
  it('titles its pane, and its screen draws the pane’s header where the module says', async () => {
    await mount()
    location.hash = '#/sonda/item/A'
    await expect.element(page.getByText('Item A, aba resumo')).toBeVisible()
    await secondPane()

    const item = paneWith('Item A, aba resumo')
    expect(item.getAttribute('aria-label')).toBe('Painel 1 de 2: Sonda A')
    expect(item.querySelector('.app-pane-head')).toBeNull()
    expect(item.querySelector('.probe-head [aria-label="Fechar painel"]')).not.toBeNull()

    location.hash = '#/sonda'
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    const list = paneWith('Nenhum item, aba resumo')
    expect(list.getAttribute('aria-label')).toBe('Painel 2 de 2: Sonda')
    expect(list.querySelector('.app-pane-head')?.textContent).toContain('Sonda')
    expect(list.querySelector('.probe-head [aria-label="Fechar painel"]')).toBeNull()
  })

  it('says its title while its screen arrives, with the pane’s controls where it says', async () => {
    await mount(createProbeModule({ load: () => new Promise(() => undefined) }))
    await secondPane()

    location.hash = '#/sonda/item/A'
    await expect.element(page.getByText('Carregando a sonda…')).toBeVisible()
    const waiting = paneWith('Carregando a sonda…')
    expect(waiting.querySelector('.notes-loading h1')?.textContent).toBe('Sonda A')
    expect(waiting.querySelector('.notes-loading-tabs [aria-label="Fechar painel"]')).not.toBeNull()
    expect(waiting.querySelector('.app-pane-head')).toBeNull()

    location.hash = '#/sonda'
    await expect
      .poll(() => paneWith('Carregando a sonda…').querySelector('h1')?.textContent)
      .toBe('Sonda')
    expect(paneWith('Carregando a sonda…').querySelector('.notes-loading-tabs')).toBeNull()
  })

  it('is shown by one pane when the module says so: asked for again, that pane is focused', async () => {
    await mount()
    location.hash = '#/sonda/item/A'
    await expect.element(page.getByText('Item A, aba resumo')).toBeVisible()
    const first = paneWith('Item A, aba resumo').getAttribute('data-pane-id')
    await secondPane()

    // By its address, from the other pane.
    location.hash = '#/sonda/item/A'
    await expect.poll(() => focusedPane()).toBe(first)
    expect(panes()).toHaveLength(2)
    expect(document.body.textContent.split('Item A, aba resumo')).toHaveLength(2)

    // Beside, from the other pane's screen.
    const other = panes().find((pane) => pane.getAttribute('data-pane-id') !== first)
    other?.focus()
    await expect.poll(() => focusedPane()).not.toBe(first)
    location.hash = '#/sonda'
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Abrir o item A ao lado' }).last())
    await expect.poll(() => focusedPane()).toBe(first)
    expect(panes()).toHaveLength(2)

    // Another place (the same item at another tab) goes to the focused pane, as any place does.
    // The keyboard may still be in that pane (WebKit does not focus a clicked button): it leaves,
    // then comes back.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    other?.focus()
    await expect.poll(() => focusedPane()).not.toBe(first)
    location.hash = '#/sonda/item/A?aba=detalhe'
    await expect.element(page.getByText('Item A, aba detalhe')).toBeVisible()
    expect(focusedPane()).not.toBe(first)
    expect(panes()).toHaveLength(2)
  })

  it('knows the room beside it, where a place is shown, and which pane has the focus', async () => {
    await mount()
    location.hash = '#/sonda/item/A'
    await expect.element(page.getByText('Cabe um painel ao lado')).toBeVisible()
    const first = paneWith('Item A, aba resumo').getAttribute('data-pane-id')

    await userEvent.click(page.getByRole('button', { name: 'Onde está a nota' }))
    await expect.element(page.getByText('A nota está em nenhum painel')).toBeVisible()

    // Beside, and this pane takes the focus back.
    await userEvent.click(page.getByRole('button', { name: 'Abrir a nota ao lado e ficar' }))
    await expect.poll(() => panes().length).toBe(2)
    await expect.poll(() => focusedPane()).toBe(first)
    expect(location.hash).toBe('#/sonda/item/A')

    await userEvent.click(page.getByRole('button', { name: 'Onde está a nota' }))
    await expect.element(page.getByText('A nota está em outro painel')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Onde está este lugar' }))
    await expect.element(page.getByText('Este lugar está neste painel')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Mostrar no outro painel' }))
    await expect.element(page.getByText('Nenhum outro painel o mostra')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tem o foco' }))
    await expect.element(page.getByText('Este painel tem o foco')).toBeVisible()

    // The other pane takes the focus; a click that does not focus this one asks again.
    panes()
      .find((pane) => pane.getAttribute('data-pane-id') !== first)
      ?.focus()
    await expect.poll(() => focusedPane()).not.toBe(first)
    page
      .getByRole('button', { name: 'Tem o foco' })
      .element()
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await expect.element(page.getByText('Este painel não tem o foco')).toBeVisible()
  })

  it('gives the focus to another pane that shows the same place', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(page.getByText('Nenhum item, aba resumo')).toBeVisible()
    const first = paneWith('Nenhum item, aba resumo').getAttribute('data-pane-id')
    await secondPane()
    // The list is not single: two panes may show it.
    location.hash = '#/sonda'
    await expect.poll(() => document.querySelectorAll('.probe').length).toBe(2)
    expect(focusedPane()).not.toBe(first)

    await userEvent.click(page.getByRole('button', { name: 'Mostrar no outro painel' }).last())
    await expect.poll(() => focusedPane()).toBe(first)
  })

  it('has no room beside it in a narrow window, and has it again when the window widens', async () => {
    await mount()
    location.hash = '#/sonda'
    await expect.element(page.getByText('Cabe um painel ao lado')).toBeVisible()
    await page.viewport(600, 800)
    await expect.element(page.getByText('Não cabe um painel ao lado')).toBeVisible()
    await page.viewport(1280, 800)
    await expect.element(page.getByText('Cabe um painel ao lado')).toBeVisible()
  })
})
