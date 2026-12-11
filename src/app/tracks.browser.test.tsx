import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { getCommands, isAvailable, runCommand, type Command } from '@/kernel'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { createSession } from '@/session'
import { createIndex, createMemoryIndexCache, planProblem } from '@/vault'
import { App } from './App'
import { GUIDES_KEY } from './guides/guides'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController } from './theme/theme'

// Roadmaps as the rest of the app knows it, wherever its code lives: its commands in the palette
// (ids, titles, groups, words, order, and when "Marcar nota como estudada" is offered), its screens
// in a pane (the pane's title, one roadmap in two panes), where a block's references open (in the
// same pane, or beside it with a modifier), "Editar arquivo" and the way back, and the bar shown
// with a roadmap's note.

const ROADMAP = 'tracks/Caminhos.md'

const ROADMAP_TEXT = [
  '---',
  'type: track',
  'id: t-caminhos',
  'title: Caminhos',
  '---',
  'Do começo ao fim.',
  '',
  '## Fundamentos',
  '',
  '- [[Grafos]]',
  '- [[01-a]]',
  '- [[problems/two-sum/problem]]',
  '- [[courses/Python/course]]',
  '- [[courses/Python/course#Funções]]',
  '- [[Fluxo.excalidraw]]',
  '- [[foto.png]]',
  '',
  '## Pesos',
  '',
  '- Relaxamento',
  '',
  '```roadmap',
  'version 1',
  '```',
  '',
].join('\n')

let root: Root | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
  location.hash = '#/'
  document.documentElement.dataset['motion'] = 'reduce'
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset['motion']
})

async function writeVault(fs: VaultFS): Promise<void> {
  await fs.write('notes/Grafos.md', '---\nid: n-grafos\n---\nVértices e arestas.\n')
  await fs.write('notes/Sem id.md', 'Uma nota sem cabeçalho.\n')
  await fs.write(
    'courses/Python/course.md',
    '---\ntype: course\nid: c-py\ntitle: Python\n---\n## Básico\n- [[01-a]]\n## Funções\n- [[02-b]]\n',
  )
  await fs.write(
    'courses/Python/01-a.md',
    '---\ntype: lesson\nid: l-a\ncourse: c-py\ntitle: Variáveis\n---\nTexto.\n',
  )
  await fs.write(
    'courses/Python/02-b.md',
    '---\ntype: lesson\nid: l-b\ncourse: c-py\ntitle: Definir funções\n---\nTexto.\n',
  )
  const planned = planProblem({
    title: 'Soma de dois',
    entry: 'twoSum',
    lang: 'js',
    statement: 'Devolva os índices dos dois números que somam o alvo.',
    cases: [{ args: [[2, 7, 11, 15], 9], expected: [0, 1] }],
  })
  for (const file of planned.plan.files) {
    await fs.write(`problems/two-sum/${file.name}`, file.text)
  }
  await fs.write(
    'notes/Fluxo.excalidraw',
    JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }),
  )
  await fs.write('notes/foto.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))
  await fs.write(ROADMAP, ROADMAP_TEXT)
}

async function mount(): Promise<void> {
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
  await userEvent.click(page.getByRole('button', { name: 'Começar' }))
  await expect.element(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  const fs = session.vaultFs()
  if (fs === null) throw new Error('no vault')
  await writeVault(fs)
}

const panes = () => [...document.querySelectorAll<HTMLElement>('[data-pane-id]')]

/** The pane with the focus: the only one, or the one marked so among several. */
const focusedPane = () =>
  panes().length === 1 ? panes()[0] : panes().find((pane) => pane.hasAttribute('data-focused'))

/** The panes that show the roadmap's map. */
const maps = () =>
  panes().filter((pane) => pane.querySelector('[role="tree"][aria-label^="Mapa do roadmap"]'))

function command(id: string): Command {
  const found = getCommands().find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`no command ${id}`)
  return found
}

const described = (commands: readonly Command[]) =>
  commands.map(({ id, title, group, keywords }) => ({ id, title, group, keywords }))

/** The roadmap's map in the focused pane, by its address. */
async function openRoadmap(): Promise<void> {
  location.hash = '#/tracks/Caminhos.md'
  await fundamentals()
}

/** The block "Fundamentos" on the map of the focused pane, once it is drawn. */
async function fundamentals(): Promise<HTMLElement> {
  let found: HTMLElement | undefined
  await expect
    .poll(
      () => {
        const pane = focusedPane()
        found = [
          ...(pane?.querySelectorAll<HTMLElement>(
            '[role="tree"][aria-label="Mapa do roadmap Caminhos"] [role="treeitem"]',
          ) ?? []),
        ].find((block) => block.textContent.trim() === 'Fundamentos')
        return found !== undefined
      },
      { timeout: 10_000 },
    )
    .toBe(true)
  if (found === undefined) throw new Error('no block')
  return found
}

/** The references of the block "Fundamentos", in its panel. */
async function openBlock(): Promise<void> {
  await userEvent.click(await fundamentals())
  await expect
    .element(page.getByRole('complementary', { name: 'Fundamentos' }).getByText('Onde estudar'))
    .toBeVisible()
}

function reference(name: string) {
  return page
    .getByRole('complementary', { name: 'Fundamentos' })
    .getByRole('link', { name, exact: true })
}

/** Each reference of the block, by its name, and the address it opens. */
const REFERENCES: readonly [string, string][] = [
  ['Grafos', '#/notes/notes/Grafos.md'],
  // A lesson's note is shown on its course's screen.
  ['Variáveis', '#/courses/Python/01-a'],
  ['Soma de dois', '#/problems/two-sum'],
  ['Python', '#/courses/Python'],
  ['Python › Funções', '#/courses/Python?modulo=Fun%C3%A7%C3%B5es'],
  ['Fluxo.excalidraw', '#/desenhos/notes/Fluxo.excalidraw'],
  ['foto.png', '#/arquivos/notes/foto.png'],
]

describe('the commands of Roadmaps', () => {
  it('keep their ids, titles, groups, words and order', async () => {
    await mount()
    const all = getCommands()
    const at = all.findIndex((candidate) => candidate.id === 'nav.tracks')
    expect(described(all.slice(at, at + 5))).toEqual([
      {
        id: 'nav.tracks',
        title: 'Ir para Roadmaps',
        group: 'Navegação',
        keywords: ['roadmaps', 'roadmap', 'trilhas', 'trilha', 'mapa', 'tracks'],
      },
      {
        id: 'tracks.new',
        title: 'Novo roadmap',
        group: 'Roadmaps',
        keywords: [
          'roadmap',
          'novo',
          'criar',
          'modelo',
          'ia',
          'mapa',
          'trilha',
          'roteiro',
          'track',
        ],
      },
      {
        id: 'tracks.import',
        title: 'Importar roadmap',
        group: 'Roadmaps',
        keywords: ['roadmap', 'importar', 'colar', 'claude', 'chatgpt', 'ia', 'trilha', 'import'],
      },
      {
        id: 'tracks.newCategory',
        title: 'Nova categoria de roadmaps',
        group: 'Roadmaps',
        keywords: ['roadmap', 'categoria', 'nova', 'grupo', 'seção', 'organizar', 'category'],
      },
      {
        id: 'tracks.studied',
        title: 'Marcar nota como estudada',
        group: 'Roadmaps',
        keywords: ['estudada', 'marcar', 'nota', 'roadmap', 'trilha', 'studied'],
      },
    ])
  })

  it('go to the list, and show "Novo roadmap" and "Importar roadmap"', async () => {
    await mount()
    expect(runCommand('nav.tracks')).toBe(true)
    await expect.poll(() => location.hash).toBe('#/tracks')
    await expect.element(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
    expect(runCommand('tracks.new')).toBe(true)
    await expect.element(page.getByRole('dialog', { name: 'Novo roadmap' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog', { name: 'Novo roadmap' })).not.toBeInTheDocument()
    expect(runCommand('tracks.import')).toBe(true)
    await expect.element(page.getByRole('dialog', { name: 'Importar roadmap' })).toBeVisible()
  })

  it('make a category from anywhere: the list shows, with the dialog open', async () => {
    await mount()
    expect(location.hash).toBe('#/')
    expect(runCommand('tracks.newCategory')).toBe(true)
    await expect.poll(() => location.hash).toBe('#/tracks')
    await expect.element(page.getByRole('dialog', { name: 'Nova categoria' })).toBeVisible()
  })

  it('offer to mark as studied only while the focused pane shows a note', async () => {
    await mount()
    expect(isAvailable(command('tracks.studied'))).toBe(false)
    // Run anyway (the palette would not offer it): it says why it cannot.
    await command('tracks.studied').run()
    await expect.element(page.getByText('O painel em foco não mostra uma nota.')).toBeVisible()

    location.hash = '#/notes/notes/Sem%20id.md'
    await expect.element(page.getByText('Uma nota sem cabeçalho.')).toBeVisible()
    await expect.poll(() => isAvailable(command('tracks.studied'))).toBe(true)
    expect(runCommand('tracks.studied')).toBe(true)
    await expect
      .element(
        page.getByText('Esta nota não tem id no cabeçalho: não dá para marcá-la como estudada.'),
      )
      .toBeVisible()

    location.hash = '#/notes/notes/Grafos.md'
    await expect.element(page.getByText('Vértices e arestas.')).toBeVisible()
    expect(runCommand('tracks.studied')).toBe(true)
    await expect.element(page.getByText('“Grafos” marcada como estudada.')).toBeVisible()

    // A second pane takes the focus, on the recent notes: not a note.
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => panes().length).toBe(2)
    await expect.poll(() => isAvailable(command('tracks.studied'))).toBe(false)
  })
})

describe('Roadmaps in a pane', () => {
  it('titles its pane "Roadmaps", on the list and on a roadmap, and a roadmap shows in two', async () => {
    await mount()
    location.hash = '#/tracks'
    await expect.element(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => panes().length).toBe(2)
    expect(panes()[0]?.getAttribute('aria-label')).toBe('Painel 1 de 2: Roadmaps')

    await openRoadmap()
    expect(focusedPane()?.getAttribute('aria-label')).toBe('Painel 2 de 2: Roadmaps')
    // The first pane goes to the same roadmap: both show it.
    panes()[0]?.focus()
    await expect.poll(() => focusedPane() === panes()[0]).toBe(true)
    await openRoadmap()
    await expect.poll(() => maps().length).toBe(2)
    expect(panes().map((pane) => pane.getAttribute('aria-label'))).toEqual([
      'Painel 1 de 2: Roadmaps',
      'Painel 2 de 2: Roadmaps',
    ])
  })

  it('opens each reference of a block in its own pane', async () => {
    await mount()
    for (const [name, hash] of REFERENCES) {
      await openRoadmap()
      await openBlock()
      await userEvent.click(reference(name))
      await expect.poll(() => location.hash, { message: name }).toBe(hash)
      expect(panes(), name).toHaveLength(1)
    }
  })

  it('opens each reference of a block beside it with a modifier', async () => {
    await mount()
    for (const [name, hash] of REFERENCES) {
      await openRoadmap()
      await openBlock()
      const roadmapPane = focusedPane()
      await userEvent.click(reference(name), { modifiers: ['Shift'] })
      await expect.poll(() => location.hash, { message: name }).toBe(hash)
      expect(focusedPane(), name).not.toBe(roadmapPane)
      // The roadmap stays where it was.
      expect(maps(), name).toEqual([roadmapPane])
      // Back to one pane: the others close.
      while (panes().length > 1) {
        const other = panes().find((pane) => pane !== roadmapPane)
        if (other === undefined) throw new Error('no other pane')
        other.focus()
        await expect.poll(() => focusedPane() === other).toBe(true)
        expect(runCommand('panes.close')).toBe(true)
        await expect.poll(() => panes().includes(other)).toBe(false)
      }
      roadmapPane?.focus()
    }
  })

  it('opens its note with "Editar arquivo", and goes back to the list in its pane', async () => {
    await mount()
    await openRoadmap()
    await userEvent.click(page.getByRole('button', { name: 'Mais ações de Caminhos' }))
    await userEvent.click(page.getByRole('menuitem', { name: 'Editar arquivo' }))
    await expect.poll(() => location.hash).toBe('#/notes/tracks/Caminhos.md')
    expect(panes()).toHaveLength(1)

    await openRoadmap()
    await userEvent.click(
      page.getByRole('navigation', { name: 'Roadmaps' }).getByRole('link', { name: 'Roadmaps' }),
    )
    await expect.poll(() => location.hash).toBe('#/tracks')
    await expect.element(page.getByRole('heading', { level: 1, name: 'Roadmaps' })).toBeVisible()
  })
})

describe('the bar of a roadmap’s note', () => {
  it('shows the roadmap’s progress, and "Abrir o roadmap" opens it in the note’s pane', async () => {
    await mount()
    location.hash = '#/notes/tracks/Caminhos.md'
    const open = page.getByRole('link', { name: 'Abrir o roadmap' })
    await expect.element(open, { timeout: 10_000 }).toBeVisible()
    await userEvent.click(open)
    await expect.poll(() => location.hash).toBe('#/tracks/Caminhos.md')
    await expect.poll(() => maps().length).toBe(1)
    expect(panes()).toHaveLength(1)
  })

  it('opens the roadmap in the note’s pane when another pane had the focus', async () => {
    await mount()
    location.hash = '#/notes/tracks/Caminhos.md'
    const open = page.getByRole('link', { name: 'Abrir o roadmap' })
    await expect.element(open, { timeout: 10_000 }).toBeVisible()
    const notePane = focusedPane()
    expect(runCommand('panes.new')).toBe(true)
    await expect.poll(() => panes().length).toBe(2)
    await expect.poll(() => focusedPane() !== notePane).toBe(true)
    const other = focusedPane()

    await userEvent.click(open)
    await expect.poll(() => maps()).toEqual([notePane])
    expect(other?.querySelector('[role="tree"]')).toBeNull()
  })
})
