import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile } from './app/fixtures'

// The notes area's file side in the built app, on real browser storage: the file tree, the
// palette's search, backlinks, the daily note and the trash.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function modKey(page: Page): Promise<'Meta' | 'Control'> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  return announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
}

async function press(page: Page, shortcut: string): Promise<void> {
  await page.keyboard.press(shortcut.replace('Mod', await modKey(page)))
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

/** Writes notes behind the app's back, then reloads so the app reads them. */
async function seed(page: Page, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

function noteHash(path: string): string {
  return `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

async function openNote(page: Page, path: string): Promise<void> {
  await page.evaluate((hash) => {
    location.hash = hash
  }, noteHash(path))
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(editor(page)).toBeVisible()
}

/** Every vault file read straight from the browser's storage, retried while a save runs. */
async function filesNow(page: Page): Promise<Record<string, string>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = await vaultFiles(page)
      // WebKit on macOS reports stored names in NFD; vault paths are NFC.
      return Object.fromEntries(
        Object.entries(files).map(([path, entry]) => [
          path.normalize('NFC'),
          entry.slice(entry.indexOf(' ') + 1),
        ]),
      )
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('NotFoundError')) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function paths(page: Page): Promise<string[]> {
  return Object.keys(await filesNow(page))
    .filter((path) => !path.startsWith('.studydom/'))
    .sort()
}

/** The sidebar's tree in its default view: the person's own notes. */
function tree(page: Page) {
  return page.getByRole('tree', { name: 'Minhas notas' })
}

function row(page: Page, name: string) {
  return tree(page).getByRole('treeitem', { name, exact: true })
}

function status(page: Page) {
  return page.locator('.app-announcement-line')
}

test.describe('the file tree', () => {
  test('creates, renames, moves and deletes with the keyboard only', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/Grafos.md': 'Vértices.\n', 'notes/temas/Filas.md': 'FIFO.\n' })
    const page = app.page

    // Into the tree: one tab stop; the arrows open a folder of the notes.
    await row(page, 'temas').focus()
    await page.keyboard.press('ArrowRight')
    await expect(row(page, 'temas')).toHaveAttribute('aria-expanded', 'true')

    // A new folder from the actions menu (Shift+F10), named in place.
    await page.keyboard.press('Shift+F10')
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    // Opened from the keyboard, the menu starts on its first item.
    await expect(menu.getByRole('menuitem', { name: 'Nova nota aqui' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(menu.getByRole('menuitem', { name: 'Nova pasta aqui' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('textbox', { name: 'Nome da nova pasta' })).toBeFocused()
    await page.keyboard.type('estruturas')
    await page.keyboard.press('Enter')
    await expect(row(page, 'estruturas')).toBeFocused()
    await expect.poll(() => paths(page)).toContain('notes/temas/estruturas/.keep')

    // Rename: type-ahead to the note, F2, a name with characters a file cannot hold.
    await page.keyboard.press('g')
    await expect(row(page, 'Grafos')).toBeFocused()
    await page.keyboard.press('F2')
    const field = page.getByRole('textbox', { name: 'Novo nome para Grafos' })
    await expect(field).toBeFocused()
    await page.keyboard.type('Teoria: grafos #1')
    await expect(page.getByText('Vai ficar Teoria grafos 1.md')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(row(page, 'Teoria grafos 1')).toBeFocused()
    await expect.poll(() => paths(page)).toContain('notes/Teoria grafos 1.md')

    // Move: "Mover para…" picks a folder by typing.
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menuitem', { name: 'Abrir Enter' })).toBeFocused()
    for (const name of [
      'Abrir em nova aba',
      'Abrir ao lado',
      'Importância',
      'Fixar no topo',
      'Renomear',
      'Mover para…',
    ]) {
      await page.keyboard.press('ArrowDown')
      await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeFocused()
    }
    await page.keyboard.press('Enter')
    const picker = page.getByRole('dialog', { name: 'Mover Teoria grafos 1' })
    await expect(picker).toBeVisible()
    await page.keyboard.type('estrut')
    await page.keyboard.press('Enter')
    await expect(picker).toBeHidden()
    await expect.poll(() => paths(page)).toContain('notes/temas/estruturas/Teoria grafos 1.md')
    await expect(status(page)).toContainText('foi para “temas/estruturas”')

    // Delete moves to the trash.
    await row(page, 'Teoria grafos 1').focus()
    await page.keyboard.press('Delete')
    await expect(status(page)).toContainText('“Teoria grafos 1” foi para a lixeira.')
    await expect(row(page, 'Teoria grafos 1')).toHaveCount(0)
    const after = await paths(page)
    expect(after).not.toContain('notes/temas/estruturas/Teoria grafos 1.md')
    const trashed = Object.keys(await filesNow(page)).filter((path) =>
      path.endsWith('/files/notes/temas/estruturas/Teoria grafos 1.md'),
    )
    expect(trashed).toHaveLength(1)
  })

  test('remembers the open folders after a reload', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, {
      'notes/estruturas/árvores/AVL.md': 'Rotações.\n',
      'notes/algoritmos/Busca.md': 'Binária.\n',
    })
    const page = app.page

    await row(page, 'estruturas').click()
    await row(page, 'árvores').click()
    await expect(row(page, 'AVL')).toBeVisible()
    await expect(row(page, 'Busca')).toHaveCount(0)

    await page.reload()
    await expect(row(page, 'AVL')).toBeVisible()
    await expect(row(page, 'árvores')).toHaveAttribute('aria-expanded', 'true')
    await expect(row(page, 'algoritmos')).toHaveAttribute('aria-expanded', 'false')
  })
})

test.describe('renaming (G3)', () => {
  test('updates the link in another note, reports the count, and the tab follows', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, {
      'notes/Grafos.md': 'Vértices e arestas.\n',
      'notes/Origem.md': 'Ver [[Grafos]] e [[Grafos#Arestas|as arestas]].\n',
    })
    const page = app.page
    await openNote(page, 'notes/Grafos.md')

    await page.getByRole('button', { name: 'Renomear nota' }).click()
    const field = page.getByRole('textbox', { name: 'Nome da nota' })
    await expect(field).toBeFocused()
    await field.fill('Teoria dos grafos')
    await page.keyboard.press('Enter')

    await expect(status(page)).toContainText(
      '“Grafos” agora se chama “Teoria dos grafos”. 2 links atualizados em 1 nota.',
    )
    await expect(page.getByRole('heading', { level: 1, name: 'Teoria dos grafos' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Teoria dos grafos' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('tab')).toHaveCount(1)
    expect(await page.evaluate(() => location.hash)).toBe(noteHash('notes/Teoria dos grafos.md'))
    const files = await filesNow(page)
    expect(files['notes/Origem.md']).toBe(
      'Ver [[Teoria dos grafos]] e [[Teoria dos grafos#Arestas|as arestas]].\n',
    )
    expect(files['notes/Grafos.md']).toBeUndefined()
    await expect(editor(page)).toContainText('Vértices e arestas.')
  })

  test('a note with unsaved text loses nothing', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/Rascunho.md': 'Começo.\n' })
    const page = app.page
    await openNote(page, 'notes/Rascunho.md')

    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' E o fim digitado agora.')
    // At once, before the automatic save: rename from the tree.
    await row(page, 'Rascunho').focus()
    await page.keyboard.press('F2')
    await page.keyboard.type('Revisão')
    await page.keyboard.press('Enter')

    await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
    await expect
      .poll(async () => (await filesNow(page))['notes/Revisão.md'])
      .toBe('Começo. E o fim digitado agora.\n')
    expect((await filesNow(page))['notes/Rascunho.md']).toBeUndefined()
    await expect(editor(page)).toContainText('Começo. E o fim digitado agora.')
    await expect(page.locator('.note-status')).toContainText('Salvo')
  })
})

test.describe('the palette', () => {
  test('finds body text with accents typed without accents and opens the note', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, {
      'notes/Árvores balanceadas.md': 'Uma árvore AVL usa rotações para manter a altura.\n',
      'notes/Filas.md': 'Primeiro a entrar, primeiro a sair.\n',
    })
    const page = app.page

    await press(page, 'Mod+k')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await page.keyboard.type('rotacoes')
    const hit = palette.getByRole('option', { name: /Árvores balanceadas/ })
    await expect(hit).toBeVisible()
    await expect(hit).toContainText('rotações')
    await expect(hit.locator('mark')).toHaveText('rotações')
    await expect(hit).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')

    await expect(page.getByRole('heading', { level: 1, name: 'Árvores balanceadas' })).toBeVisible()
  })

  test('matches titles first, offers to create a note, and > keeps only commands', async ({
    app,
  }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/Grafos.md': 'Vértices.\n' })
    const page = app.page

    await press(page, 'Mod+k')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await page.keyboard.type('graf')
    await expect(palette.getByRole('option').first()).toHaveAccessibleName(/^Grafos/)
    await page.keyboard.press('Escape')

    await press(page, 'Mod+k')
    await page.keyboard.type('> nota')
    await expect(palette.getByRole('option', { name: /Grafos/ })).toHaveCount(0)
    await expect(palette.getByRole('option', { name: 'Nova nota' })).toBeVisible()
    await page.keyboard.press('Escape')

    await press(page, 'Mod+k')
    await page.keyboard.type('Heaps binários')
    const create = palette.getByRole('option', { name: 'Criar nota “Heaps binários”' })
    await expect(create).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Heaps binários' })).toBeVisible()
    await expect(editor(page)).toBeFocused()
    await expect.poll(() => paths(page)).toContain('notes/Heaps binários.md')
  })
})

test.describe('backlinks', () => {
  test('appear after a link is written and go after it is removed', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/Alvo.md': 'Destino.\n', 'notes/Origem.md': 'Texto.\n' })
    const page = app.page
    const panel = page.getByRole('complementary', { name: /^Menções/ })

    await openNote(page, 'notes/Alvo.md')
    await expect(panel).toContainText('Nenhuma nota aponta para esta ainda.')

    await openNote(page, 'notes/Origem.md')
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Ver [[Alvo]] agora.')
    await page.getByRole('tab', { name: 'Alvo' }).click()
    const mention = panel.getByRole('link', { name: /Origem/ })
    await expect(mention).toBeVisible()
    await expect(mention.locator('mark')).toHaveText('Alvo')
    await expect(page.getByRole('button', { name: 'Ocultar menções 1' })).toBeVisible()

    await mention.click()
    await expect(page.getByRole('heading', { level: 1, name: 'Origem' })).toBeVisible()
    await editor(page).locator('p').first().click({ clickCount: 3 })
    await page.keyboard.type('Sem links.')
    await page.getByRole('tab', { name: 'Alvo' }).click()
    await expect(panel).toContainText('Nenhuma nota aponta para esta ainda.')
  })
})

test.describe('deleting', () => {
  test('Desfazer brings back the note and its tab', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/Heaps.md': 'Um heap binário.\n', 'notes/Filas.md': 'FIFO.\n' })
    const page = app.page
    await openNote(page, 'notes/Filas.md')
    await openNote(page, 'notes/Heaps.md')

    await press(page, 'Mod+k')
    await page.keyboard.type('excluir nota')
    await page.keyboard.press('Enter')

    await expect(status(page)).toContainText('“Heaps” foi para a lixeira.')
    await expect(page.getByRole('tab')).toHaveText(['Filas'])
    await expect(page.getByRole('heading', { level: 1, name: 'Filas' })).toBeVisible()
    expect(await paths(page)).not.toContain('notes/Heaps.md')

    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Heaps' })).toBeVisible()
    await expect(page.getByRole('tab')).toHaveText(['Filas', 'Heaps'])
    await expect(editor(page)).toContainText('Um heap binário.')
    expect(await paths(page)).toContain('notes/Heaps.md')
  })

  test('restores from the Trash and empties it', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    await seed(app.page, { 'notes/A.md': 'a\n', 'notes/B.md': 'b\n' })
    const page = app.page
    await row(page, 'A').focus()
    await page.keyboard.press('Delete')
    await expect(row(page, 'A')).toHaveCount(0)
    await row(page, 'B').focus()
    await page.keyboard.press('Delete')
    await expect(row(page, 'B')).toHaveCount(0)

    await press(page, 'Mod+k')
    await page.keyboard.type('abrir lixeira')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Lixeira' })).toBeVisible()
    await page.getByRole('button', { name: 'Restaurar A' }).click()
    await expect(page.getByRole('button', { name: 'Restaurar A' })).toHaveCount(0)
    await expect(row(page, 'A')).toBeVisible()
    expect(await paths(page)).toContain('notes/A.md')

    await page.getByRole('button', { name: 'Esvaziar lixeira' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Esvaziar a lixeira?' })
    await expect(confirm).toContainText('1 item vai ser apagado de vez')
    await confirm.getByRole('button', { name: 'Apagar de vez' }).click()
    await expect(page.getByText('A lixeira está vazia.')).toBeVisible()
    const files = Object.keys(await filesNow(page))
    expect(files.some((path) => path.startsWith('.studydom/trash/'))).toBe(false)
    expect(files).not.toContain('notes/B.md')
  })
})

test.describe('the daily note', () => {
  test('opens from its shortcut and is created only once', async ({ app }) => {
    await app.open()
    await createVault(app.page)
    const page = app.page
    const today = await page.evaluate(() => {
      const now = new Date()
      const pad = (value: number) => String(value).padStart(2, '0')
      return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    })

    await page.keyboard.press('Alt+Shift+D')
    await expect(page.getByRole('heading', { level: 1, name: today })).toBeVisible()
    await editor(page).click()
    await page.keyboard.type('Revisar heaps.')
    await expect
      .poll(async () => (await filesNow(page))[`daily/${today}.md`])
      .toContain('Revisar heaps.')

    await page.getByRole('link', { name: 'Início' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await press(page, 'Mod+k')
    await page.keyboard.type('nota de hoje')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: today })).toBeVisible()
    await expect(editor(page)).toContainText('Revisar heaps.')
    expect((await paths(page)).filter((path) => path.startsWith('daily/'))).toEqual([
      `daily/${today}.md`,
    ])
  })
})
