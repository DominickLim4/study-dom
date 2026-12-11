import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { AnyModule } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultPath } from '@/platform/types'
import { createSession, type Session } from '@/session'
import { createIndex, createMemoryIndexCache } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { APP_MODULES, startModules } from './modules'
import { routeHref } from './router'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'
import { createProbeModule } from './testing/probe-module'
import { createProbeNotes } from './testing/probe-notes'

// The notes' slots a module fills, in the real app. The probe ("sonda") draws the blocks whose
// language is 'sonda': a lesson shows the drawing when read, and the code when written with the
// block opened; a note shows the drawing in its editor; without the probe the block is code. And
// the notes the probe types show its bar and the title it gives; the frontmatter alone types none.

const SOURCE = ['primeira linha', 'segunda linha'].join('\n')
const BLOCK = ['```sonda', SOURCE, '```']

const COURSE: VaultPath = 'courses/grafos/course.md'
const LESSON: VaultPath = 'courses/grafos/01-sonda.md'
const NOTE: VaultPath = 'notas/Sonda.md'
const TYPED: VaultPath = 'notas/Tipada.md'

const FILES: Record<VaultPath, string> = {
  [COURSE]: [
    '---',
    'type: course',
    'id: c-grafos',
    'title: "Grafos"',
    '---',
    'Um curso curto.',
    '',
    '- [[01-sonda|Aula da sonda]]',
    '',
  ].join('\n'),
  [LESSON]: [
    '---',
    'type: lesson',
    'id: aula-sonda',
    'course: c-grafos',
    'title: Aula da sonda',
    '---',
    'Um bloco da sonda.',
    '',
    ...BLOCK,
    '',
  ].join('\n'),
  [NOTE]: ['# Sonda', '', 'Um bloco da sonda.', '', ...BLOCK, ''].join('\n'),
  [TYPED]: ['---', 'type: sonda', 'title: Pelo frontmatter', '---', 'Uma nota da sonda.', ''].join(
    '\n',
  ),
}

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

async function mount(modules: readonly AnyModule[]): Promise<Session> {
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
  const fs = session.vaultFs()
  if (fs === null) throw new Error('no vault')
  for (const [path, text] of Object.entries(FILES)) await fs.write(path, text)
  return session
}

const drawing = () => page.getByTestId('probe-drawing')
const sourceToggle = () => document.querySelector<HTMLButtonElement>('.note-code-source')
/** The block's code as shown (not the copy kept hidden behind a drawing). */
const shownCode = () =>
  [...document.querySelectorAll<HTMLElement>('.note-code pre:not([data-source-hidden]) code')]
    .map((code) => code.textContent)
    .join('\n')

async function openLesson(write: boolean) {
  location.hash = `#/courses/grafos/01-sonda${write ? '?escrever' : ''}`
  // Read, the lesson is a document under its title; written, it is the note's editor.
  await expect
    .element(
      write
        ? page.getByRole('textbox', { name: 'Texto da nota Aula da sonda' })
        : page.getByRole('heading', { level: 1, name: 'Aula da sonda' }),
    )
    .toBeVisible()
  await expect.element(page.getByText('Um bloco da sonda.')).toBeVisible()
}

describe('a fenced block a module draws', () => {
  it('shows the drawing when the lesson is read', async () => {
    await mount([...APP_MODULES, createProbeModule()])
    await openLesson(false)

    await expect.element(drawing()).toBeVisible()
    await expect.element(drawing()).toMatchTextContent('2 linhas')
    expect(shownCode()).toBe('')
  })

  it('shows the code when the lesson is written with the block opened', async () => {
    await mount([...APP_MODULES, createProbeModule()])
    await openLesson(true)

    await expect.element(drawing()).toBeVisible()
    await expect.poll(sourceToggle).not.toBeNull()
    const toggle = sourceToggle()
    if (toggle === null) throw new Error('no toggle')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    toggle.focus()
    await userEvent.keyboard('{Enter}')

    await expect.poll(() => sourceToggle()?.getAttribute('aria-pressed')).toBe('true')
    await expect.element(drawing()).not.toBeInTheDocument()
    await expect.poll(shownCode).toBe(SOURCE)
  })

  it('shows the drawing in a note', async () => {
    await mount([...APP_MODULES, createProbeModule()])
    location.hash = routeHref({ name: 'note', path: NOTE })

    await expect.element(drawing()).toBeVisible()
    expect(shownCode()).toBe('')
  })
})

describe('the same blocks without the module', () => {
  it('shows the lesson’s block as code', async () => {
    await mount(APP_MODULES)
    await openLesson(false)

    await expect.poll(shownCode).toBe(SOURCE)
    await expect.element(drawing()).not.toBeInTheDocument()
  })

  it('shows the note’s block as code', async () => {
    await mount(APP_MODULES)
    location.hash = routeHref({ name: 'note', path: NOTE })

    await expect.poll(shownCode).toBe(SOURCE)
    await expect.element(drawing()).not.toBeInTheDocument()
  })
})

const accessory = () => page.getByTestId('probe-accessory')
const heading = (name: string) => page.getByRole('heading', { level: 1, name })
const tab = (name: string) => page.getByRole('tab', { name })

async function openTyped() {
  location.hash = routeHref({ name: 'note', path: TYPED })
  await expect.element(page.getByText('Uma nota da sonda.')).toBeVisible()
}

describe('the notes a module types', () => {
  it('shows the module’s bar and the title it gives, in the header and the tab', async () => {
    const notes = createProbeNotes()
    notes.know({ [TYPED]: 'Caderno da sonda' })
    await mount([...APP_MODULES, createProbeModule({ notes })])
    await openTyped()

    await expect.element(accessory().first()).toBeVisible()
    await expect.element(heading('Caderno da sonda')).toBeVisible()
    await expect.element(tab('Caderno da sonda')).toBeVisible()
  })

  it('takes the bar away when the module stops knowing the note', async () => {
    const notes = createProbeNotes()
    notes.know({ [TYPED]: 'Caderno da sonda' })
    await mount([...APP_MODULES, createProbeModule({ notes })])
    await openTyped()
    await expect.element(accessory().first()).toBeVisible()

    notes.know({})

    await expect.element(accessory().first()).not.toBeInTheDocument()
    await expect.element(heading('Tipada')).toBeVisible()
    await expect.element(tab('Tipada')).toBeVisible()
  })

  it('types no note by its frontmatter alone', async () => {
    await mount([...APP_MODULES, createProbeModule()])
    await openTyped()

    await expect.element(heading('Tipada')).toBeVisible()
    expect(document.querySelector('[data-testid="probe-accessory"]')).toBeNull()
  })
})

describe('the same notes without the module', () => {
  it('shows no bar of the module', async () => {
    await mount(APP_MODULES)
    await openTyped()

    await expect.element(heading('Tipada')).toBeVisible()
    expect(document.querySelector('[data-testid="probe-accessory"]')).toBeNull()
  })
})
