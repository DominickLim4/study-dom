import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore, VaultFS, VaultPath } from '@/platform/types'
import { SessionProvider, createSession, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import {
  addTreeSection,
  createIndex,
  createMemoryIndexCache,
  createVault,
  orderTreeFolders,
  readNotesTreeLayout,
  whenIdle,
  type VaultIndexHandle,
} from '@/vault'
import { syntheticVault } from '@/vault/testing/synthetic-vault'
import { createFileActions, type Feedback } from './actions'
import { FileTree } from './FileTree'
import { allFolders, buildTree, type TreeView } from './tree-model'

let root: Root | undefined
let session: Session | undefined

beforeEach(async () => {
  await page.viewport(1280, 900)
})

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

async function mount(
  files: Record<VaultPath, string>,
  expanded: 'all' | 'none' = 'none',
  wrapLocal: (local: LocalStore) => LocalStore = (local) => local,
  view: TreeView = 'all',
  prepare: (fs: VaultFS) => Promise<void> = () => Promise.resolve(),
  shownFirst: VaultPath | null = null,
) {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('memory platform always has a vault')
  const vault = await createVault(fs)
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  await prepare(vault.fs)
  const opened: VaultPath[] = []
  const reports: Feedback[] = []
  const made: { index: VaultIndexHandle | null } = { index: null }
  session = createSession(platform, {
    save: () => undefined,
    createIndex: (open) => {
      made.index = createIndex(open.fs, open.info.vaultId, createMemoryIndexCache())
      return made.index
    },
  })
  await session.open()
  const index = session.index()
  if (index === null || made.index === null) throw new Error('no index')
  await whenIdle(made.index)
  if (expanded === 'all') {
    const folders = allFolders(buildTree(await index.tree())).map((node) => node.path)
    await platform.local.set(`file-tree-expanded:${vault.info.vaultId}`, folders)
  }
  const current = session
  const actions = createFileActions({
    fs: vault.fs,
    flushPending: (path) => current.flushPending(path),
    workspace: () => Promise.resolve(null),
    report: (feedback) => reports.push(feedback),
    open: (path) => opened.push(path),
    isShown: () => false,
  })
  const container = document.createElement('div')
  container.style.height = '800px'
  container.style.display = 'flex'
  container.style.flexDirection = 'column'
  document.body.append(container)
  root = createRoot(container)
  const started = performance.now()
  const tree = root
  const treeLocal = wrapLocal(platform.local)
  const render = (shown: VaultPath | null) => {
    tree.render(
      <SessionProvider session={current} storage={platform.storage}>
        <TooltipProvider>
          <FileTree
            vaultId={vault.info.vaultId}
            local={treeLocal}
            actions={actions}
            current={shown}
            onOpen={(path) => opened.push(path)}
            apple={false}
            formatShortcut={(shortcut) => shortcut.replace('Mod', 'Ctrl')}
            view={view}
            onViewChange={() => undefined}
          />
        </TooltipProvider>
      </SessionProvider>,
    )
  }
  render(shownFirst)
  return {
    opened,
    reports,
    started,
    fs: vault.fs,
    local: platform.local,
    vaultId: vault.info.vaultId,
    /** The screen shows another note (or none): the tree reveals it. */
    show: render,
  }
}

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')]
}

describe('the file tree in a browser', () => {
  it('moves with the arrows, opens folders and notes, and keeps one tab stop', async () => {
    const { opened } = await mount({
      'notes/estruturas/Grafos.md': 'Grafos.\n',
      'notes/Índice.md': 'Índice.\n',
      'daily/2026-12-01.md': 'Hoje.\n',
    })
    const notes = page.getByRole('treeitem', { name: 'notes', exact: true })
    await expect.element(notes).toBeVisible()
    expect(rows().filter((row) => row.tabIndex === 0)).toHaveLength(1)

    ;(notes.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(notes).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowRight}')
    const estruturas = page.getByRole('treeitem', { name: 'estruturas' })
    await expect.element(estruturas).toHaveFocus()
    await expect.element(estruturas).toHaveAttribute('aria-level', '2')
    await userEvent.keyboard('{End}')
    await expect.element(page.getByRole('treeitem', { name: 'Índice' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(opened).toEqual(['notes/Índice.md'])
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(notes).toHaveFocus()
    await userEvent.keyboard('{Home}')
    await expect.element(page.getByRole('treeitem', { name: 'daily' })).toHaveFocus()
    // Type-ahead, accents ignored.
    await userEvent.keyboard('i')
    await expect.element(page.getByRole('treeitem', { name: 'Índice' })).toHaveFocus()
    expect(rows().filter((row) => row.tabIndex === 0)).toHaveLength(1)
  })

  it('shows an opened folder only once it is saved, so a reload brings it back', async () => {
    const saves: (() => void)[] = []
    const { local, vaultId } = await mount(
      { 'notes/a/Grafos.md': 'Grafos.\n' },
      'none',
      (base) => ({
        get: (key) => base.get(key),
        set: (key, value) =>
          new Promise<void>((resolve) => {
            saves.push(() => {
              void base.set(key, value).then(resolve)
            })
          }),
        delete: (key) => base.delete(key),
      }),
    )
    const notes = page.getByRole('treeitem', { name: 'notes', exact: true })
    await expect.element(notes).toBeVisible()

    ;(notes.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(notes.element().getAttribute('aria-expanded')).toBe('false')
    expect(saves).toHaveLength(1)

    saves.shift()?.()
    await expect.element(notes).toHaveAttribute('aria-expanded', 'true')
    expect(await local.get(`file-tree-expanded:${vaultId}`)).toEqual(['notes'])
  })

  it('shows the file name a rename will write, and refuses a name with nothing usable', async () => {
    const { fs, reports } = await mount({ 'Grafos.md': 'Grafos.\n' })
    const row = page.getByRole('treeitem', { name: 'Grafos' })
    await expect.element(row).toBeVisible()
    ;(row.element() as HTMLElement).focus()
    await userEvent.keyboard('{F2}')
    const field = page.getByRole('textbox', { name: 'Novo nome para Grafos' })
    await expect.element(field).toHaveFocus()

    await userEvent.fill(field, '[[]]')
    await expect.element(page.getByText(/nenhum caractere que um arquivo possa ter/)).toBeVisible()
    await expect.element(field).toHaveAttribute('aria-invalid', 'true')
    await userEvent.keyboard('{Enter}')
    await expect.element(field).toBeVisible()

    await userEvent.fill(field, 'C# básico')
    await expect.element(page.getByText('Vai ficar C básico.md')).toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('treeitem', { name: 'C básico' })).toHaveFocus()
    expect(await fs.stat('C básico.md')).not.toBeNull()
    expect(reports.at(-1)?.message).toBe(
      '“Grafos” agora se chama “C básico”. Nenhum link precisou mudar.',
    )
  })

  it("shows the person's notes by default view, with the same keyboard", async () => {
    const { opened } = await mount(
      {
        'notes/estruturas/Grafos.md': 'Grafos.\n',
        'notes/Índice.md': 'Índice.\n',
        'daily/2026-12-01.md': 'Hoje.\n',
        'courses/c/course.md': 'Curso.\n',
        'problems/p/problem.md': 'Problema.\n',
      },
      'none',
      (local) => local,
      'notes',
    )
    await expect.element(page.getByRole('tree', { name: 'Minhas notas' })).toBeVisible()
    await expect
      .poll(() => rows().map((row) => row.dataset['path']))
      .toEqual(['daily', 'notes/estruturas', 'notes/Índice.md'])
    const daily = page.getByRole('treeitem', { name: 'Diário' })
    ;(daily.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}{ArrowRight}{ArrowRight}')
    const grafos = page.getByRole('treeitem', { name: 'Grafos' })
    await expect.element(grafos).toHaveFocus()
    await expect.element(grafos).toHaveAttribute('aria-level', '2')
    await userEvent.keyboard('{Enter}')
    expect(opened).toEqual(['notes/estruturas/Grafos.md'])
    // The daily notes' folder is the app's: F2 does not rename it.
    ;(daily.element() as HTMLElement).focus()
    await userEvent.keyboard('{F2}')
    expect(document.querySelector('input')).toBeNull()
  })

  it('leaves a pinned note alone on F2 and Delete in "Fixadas", and keeps the keyboard', async () => {
    const pinned = 'notes/estruturas/Grafos.md'
    const { fs } = await mount(
      {
        [pinned]: '---\nmarker: ["fixada","alta"]\n---\nGrafos.\n',
        'notes/Índice.md': 'Índice.\n',
      },
      'none',
      (local) => local,
      'notes',
    )
    const group = page.getByRole('treeitem', { name: 'Fixadas' })
    await expect.element(group).toBeVisible()
    // The folder holding the note is closed: only the row under "Fixadas" shows it.
    await expect.poll(() => rows().filter((row) => row.dataset['path'] === pinned).length).toBe(1)
    const alias = rows().find((row) => row.dataset['path'] === pinned)
    alias?.focus()
    expect(document.activeElement).toBe(alias)

    await userEvent.keyboard('{F2}')
    expect(document.querySelector('input')).toBeNull()
    // The tree still answers: the arrows move the focus.
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(group).toHaveFocus()

    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{Delete}')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(await fs.stat(pinned)).not.toBeNull()
    expect(rows().some((row) => row.dataset['path'] === pinned)).toBe(true)
  })

  it('takes a folder dropped on a separator the moment the pointer enters it, as WebKit asks', async () => {
    const { fs } = await mount(
      { 'notes/Álgebra/a.md': 'a\n', 'notes/Cozinha/c.md': 'c\n' },
      'none',
      (local) => local,
      'notes',
      async (vaultFs) => {
        await addTreeSection(vaultFs, 'Faculdade')
      },
    )
    const separator = page.getByRole('treeitem', { name: /^Faculdade/ })
    await expect.element(separator).toBeVisible()
    const algebra = page.getByRole('treeitem', { name: 'Álgebra' })
    await expect.element(algebra).toBeVisible()

    const data = new DataTransfer()
    const event = (type: string) =>
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data })
    algebra.element().dispatchEvent(event('dragstart'))
    // The browser moves the pointer in a later task: the tree has drawn the drag by then.
    await expect.element(algebra).toHaveAttribute('data-dragging', 'true')
    // WebKit fires only dragenter when the pointer reaches another element (here the separator's
    // rule), and that event alone says whether a drop is taken there.
    const rule = separator.element().querySelector('.files-rule')
    if (rule === null) throw new Error('the separator has no rule')
    const enter = event('dragenter')
    rule.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(true)
    rule.dispatchEvent(event('drop'))
    algebra.element().dispatchEvent(event('dragend'))

    await expect
      .poll(async () => (await readNotesTreeLayout(fs)).sections[0]?.folders)
      .toEqual(['notes/Álgebra'])
  })

  describe('revealing the note on screen', () => {
    const FILES = {
      'notes/estruturas/árvores/AVL.md': 'Rotações.\n',
      'notes/estruturas/Pilhas.md': 'LIFO.\n',
      'notes/algoritmos/Busca.md': 'Binária.\n',
      'notes/cozinha/Pão.md': 'Farinha.\n',
    }
    const AVL = 'notes/estruturas/árvores/AVL.md'
    const BUSCA = 'notes/algoritmos/Busca.md'
    const folder = (name: string) => page.getByRole('treeitem', { name, exact: true })
    const remembered = async (local: LocalStore, vaultId: string) =>
      ((await local.get<string[]>(`file-tree-expanded:${vaultId}`)) ?? []).slice().sort()

    it('opens its folders without remembering them, and closes them for the next note', async () => {
      const { local, vaultId, show } = await mount(
        FILES,
        'none',
        (base) => base,
        'notes',
        () => Promise.resolve(),
        AVL,
      )
      await expect.element(page.getByRole('treeitem', { name: 'AVL' })).toBeVisible()
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'true')
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'true')

      show(BUSCA)
      await expect.element(page.getByRole('treeitem', { name: 'Busca' })).toBeVisible()
      // The folders opened only to show AVL close again: the tree is back to what was chosen.
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'false')
      await expect.element(page.getByRole('treeitem', { name: 'AVL' })).not.toBeInTheDocument()
      expect(await remembered(local, vaultId)).toEqual([])
    })

    it('keeps the folders the person opened, and only those, after another note', async () => {
      const { local, vaultId, show } = await mount(
        FILES,
        'none',
        (base) => base,
        'notes',
        () => Promise.resolve(),
        AVL,
      )
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'true')
      await folder('cozinha').click()
      await expect.element(page.getByRole('treeitem', { name: 'Pão' })).toBeVisible()

      show(BUSCA)
      await expect.element(folder('algoritmos')).toHaveAttribute('aria-expanded', 'true')
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'false')
      await expect.element(folder('cozinha')).toHaveAttribute('aria-expanded', 'true')
      expect(await remembered(local, vaultId)).toEqual(['notes/cozinha'])
    })

    it("counts a revealed folder as the person's once a folder inside it is opened", async () => {
      const { local, vaultId, show } = await mount(
        { ...FILES, 'notes/estruturas/grafos/BFS.md': 'Largura.\n' },
        'none',
        (base) => base,
        'notes',
        () => Promise.resolve(),
        'notes/estruturas/Pilhas.md',
      )
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'true')
      await folder('grafos').click()
      await expect.element(page.getByRole('treeitem', { name: 'BFS' })).toBeVisible()

      show(BUSCA)
      await expect.element(folder('algoritmos')).toHaveAttribute('aria-expanded', 'true')
      // "estruturas" was open for Pilhas; opening "grafos" inside it made it the person's.
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'true')
      await expect.element(folder('grafos')).toHaveAttribute('aria-expanded', 'true')
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'false')
      expect(await remembered(local, vaultId)).toEqual([
        'notes/estruturas',
        'notes/estruturas/grafos',
      ])
    })

    it('closes a revealed folder by hand without remembering anything', async () => {
      const { local, vaultId } = await mount(
        FILES,
        'none',
        (base) => base,
        'notes',
        () => Promise.resolve(),
        AVL,
      )
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'true')
      await folder('estruturas').click()
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'false')
      await expect.element(page.getByRole('treeitem', { name: 'AVL' })).not.toBeInTheDocument()
      // Opened again by hand, it is the person's; what was revealed inside stays closed.
      await folder('estruturas').click()
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'false')
      expect(await remembered(local, vaultId)).toEqual(['notes/estruturas'])
    })

    it('closes the revealed folders too on "Recolher pastas"', async () => {
      await mount(
        FILES,
        'none',
        (base) => base,
        'notes',
        () => Promise.resolve(),
        AVL,
      )
      await expect.element(folder('árvores')).toHaveAttribute('aria-expanded', 'true')
      await page.getByRole('button', { name: 'Opções de Minhas notas' }).click()
      await page.getByRole('menuitem', { name: 'Recolher pastas' }).click()
      await expect.element(folder('estruturas')).toHaveAttribute('aria-expanded', 'false')
    })
  })

  it('renders the 2,000-note vault and answers the keyboard (measured)', async () => {
    const { files } = syntheticVault(2000)
    const { started } = await mount(files, 'all')
    await expect.poll(() => rows().length, { timeout: 20_000 }).toBeGreaterThan(2000)
    const rendered = performance.now() - started
    const count = rows().length

    const first = rows()[0]
    first?.focus()
    const keyTimes: number[] = []
    // In-page timing: from the key event to the focus on the next row, which React commits in a
    // microtask after the event (no frame waited for).
    for (let step = 0; step < 40; step++) {
      const target = document.activeElement
      const start = performance.now()
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      for (let turn = 0; turn < 50 && document.activeElement === target; turn++) {
        await Promise.resolve()
      }
      keyTimes.push(performance.now() - start)
      expect(document.activeElement).not.toBe(target)
    }
    const collapseStart = performance.now()
    await userEvent.keyboard('{Home}')
    await userEvent.keyboard('{ArrowLeft}')
    await expect.poll(() => rows().length).toBeLessThan(10)
    const collapse = performance.now() - collapseStart
    const expandStart = performance.now()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(() => rows().length).toBeGreaterThan(2000)
    const expand = performance.now() - expandStart
    keyTimes.sort((a, b) => a - b)
    const median = keyTimes[Math.floor(keyTimes.length / 2)] ?? 0

    console.info(
      `[tree bench] ${navigator.userAgent.includes('Firefox') ? 'firefox' : navigator.userAgent.includes('Chrome') ? 'chromium' : 'webkit'}: ` +
        `${String(count)} rows rendered in ${rendered.toFixed(0)} ms (from mount, index already ready); ` +
        `ArrowDown median ${median.toFixed(1)} ms, max ${(keyTimes.at(-1) ?? 0).toFixed(1)} ms; ` +
        `collapse all ${collapse.toFixed(0)} ms; expand all ${expand.toFixed(0)} ms`,
    )
    // Loose limits: they catch a regression by an order of magnitude, not a slow machine.
    expect(rendered).toBeLessThan(5000)
    expect(median).toBeLessThan(250)
  }, 60_000)

  it('keeps hundreds of folders and thousands of notes smooth in the notes view, with separators and markers (measured)', async () => {
    const FOLDERS = 400
    const PER_FOLDER = 10
    const files: Record<VaultPath, string> = {}
    for (let folder = 0; folder < FOLDERS; folder++) {
      for (let note = 0; note < PER_FOLDER; note++) {
        // Every other folder has a marked note; every tenth, a pinned one.
        const marker =
          note !== 0 || folder % 2 !== 0
            ? ''
            : [
                '---',
                `marker: ${folder % 10 === 0 ? '["fixada","alta"]' : 'media'}`,
                '---',
                '',
              ].join('\n')
        files[`notes/Pasta ${String(folder)}/Nota ${String(folder)}-${String(note)}.md`] =
          `${marker}Texto da nota ${String(folder)}-${String(note)}.\n`
      }
    }
    const { started } = await mount(files, 'all', undefined, 'notes', async (fs) => {
      // Eight separators of 25 folders each; the other 200 stay loose.
      for (let section = 0; section < 8; section++) {
        const { id } = await addTreeSection(fs, `Separador ${String(section)}`)
        const folders = Array.from(
          { length: 25 },
          (_, at) => `notes/Pasta ${String(section * 25 + at)}`,
        )
        await orderTreeFolders(fs, id, folders)
      }
    })
    const total = FOLDERS * PER_FOLDER
    await expect.poll(() => rows().length, { timeout: 30_000 }).toBeGreaterThan(total)
    // The separators and the pinned group are there, and pinned notes show their marker.
    await expect.poll(() => document.querySelectorAll('[data-group="section"]').length).toBe(8)
    expect(document.querySelector('[data-group="pinned"]')).not.toBeNull()
    expect(document.querySelectorAll('.marker-shape').length).toBeGreaterThan(200)
    const rendered = performance.now() - started
    const count = rows().length

    rows()[0]?.focus()
    const keyTimes: number[] = []
    for (let step = 0; step < 40; step++) {
      const target = document.activeElement
      const start = performance.now()
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      for (let turn = 0; turn < 50 && document.activeElement === target; turn++) {
        await Promise.resolve()
      }
      keyTimes.push(performance.now() - start)
      expect(document.activeElement).not.toBe(target)
    }
    keyTimes.sort((a, b) => a - b)
    const median = keyTimes[Math.floor(keyTimes.length / 2)] ?? 0

    console.info(
      `[notes tree bench] ${navigator.userAgent.includes('Firefox') ? 'firefox' : navigator.userAgent.includes('Chrome') ? 'chromium' : 'webkit'}: ` +
        `${String(FOLDERS)} folders, ${String(total)} notes, 8 separators: ` +
        `${String(count)} rows rendered in ${rendered.toFixed(0)} ms (from mount, index ready); ` +
        `ArrowDown median ${median.toFixed(1)} ms, max ${(keyTimes.at(-1) ?? 0).toFixed(1)} ms`,
    )
    // Loose limits: an order-of-magnitude regression, not a slow machine.
    expect(rendered).toBeLessThan(10_000)
    // Rows render in blocks, so a key press touches one or two blocks: tens of ms, not hundreds.
    expect(median).toBeLessThan(100)
  }, 90_000)
})
