import type { Locator, Page } from '@playwright/test'
import {
  expect,
  openVaultId,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
} from './app/fixtures'

// Panes side by side in the built app, on real browser storage: the arrangement and the text
// survive a reload, a note is in one pane only, closing a pane never loses text, narrow windows
// keep the panes they cannot show, and back, forward and reload land on what was seen.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

/** Creates a vault with these notes (written behind the app's back) and reloads. */
async function vaultWith(page: Page, notes: Record<string, string>): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(notes)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

function noteHash(path: string): string {
  return `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

function pane(page: Page, index: number, count: number): Locator {
  return page.getByRole('region', {
    name: new RegExp(`^Painel ${String(index)} de ${String(count)}:`),
  })
}

function editorIn(scope: Page | Locator): Locator {
  return scope.getByRole('textbox', { name: /^Texto da nota/ })
}

/** Runs a palette command by its title. */
async function command(page: Page, title: string): Promise<void> {
  await press(page, 'Mod+k')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await expect(palette).toBeVisible()
  await page.keyboard.type(`>${title}`)
  await expect(palette.getByRole('option', { name: title, exact: true })).toBeVisible()
  await palette.getByRole('option', { name: title, exact: true }).click()
  await expect(palette).toBeHidden()
}

/** Opens a note in a pane beside the focused one, from the palette (Shift+Enter). */
async function openBeside(page: Page, title: string): Promise<void> {
  await press(page, 'Mod+k')
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
  await page.keyboard.type(title)
  await expect(
    palette.getByRole('option', { name: new RegExp(`^${title}`) }).first(),
  ).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Shift+Enter')
  await expect(palette).toBeHidden()
}

/** Types at the end of the editor's last paragraph. */
async function typeAtEnd(page: Page, editor: Locator, text: string): Promise<void> {
  const paragraph = editor.locator('p').last()
  const box = await paragraph.boundingBox()
  if (box === null) throw new Error('no paragraph to type in')
  await page.mouse.click(box.x + box.width - 1, box.y + box.height - 4)
  await page.keyboard.insertText(text)
}

async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = Object.entries(await vaultFiles(page))
      // WebKit on macOS reports stored names in NFD; vault paths are NFC.
      const entry = files.find(([name]) => name.normalize('NFC') === path)?.[1]
      return entry?.slice(entry.indexOf(' ') + 1)
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function waitForFile(page: Page, path: string, part: string): Promise<void> {
  await expect.poll(async () => (await fileText(page, path))?.includes(part) ?? false).toBe(true)
}

test.describe('panes side by side', () => {
  test('two notes keep their text, their arrangement and their editors', async ({ app }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices e arestas.\n',
      'notes/Heaps.md': 'Árvore quase completa.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await openBeside(page, 'Heaps')

    const left = pane(page, 1, 2)
    const right = pane(page, 2, 2)
    await expect(left).toBeVisible()
    await expect(right).toBeVisible()
    await expect(page).toHaveURL(/#\/notes\/notes\/Heaps\.md$/)
    await typeAtEnd(page, editorIn(left), ' Lista de adjacência.')
    await typeAtEnd(page, editorIn(right), ' Raiz é o menor.')

    // Maximizing and restoring keeps every pane and never remounts an editor.
    await editorIn(right).evaluate((element) => {
      element.dataset['kept'] = 'yes'
    })
    await right.getByRole('button', { name: 'Maximizar painel' }).click()
    await expect(left).toBeHidden()
    await expect(pane(page, 2, 2)).toBeVisible()
    await right.getByRole('button', { name: 'Restaurar painéis' }).click()
    await expect(left).toBeVisible()
    await expect(editorIn(right)).toHaveAttribute('data-kept', 'yes')
    await expect(editorIn(right)).toContainText('Raiz é o menor.')

    await waitForFile(page, 'notes/Grafos.md', 'Lista de adjacência.')
    await waitForFile(page, 'notes/Heaps.md', 'Raiz é o menor.')
    await page.reload()
    await expect(editorIn(pane(page, 1, 2))).toContainText(
      'Vértices e arestas. Lista de adjacência.',
    )
    await expect(editorIn(pane(page, 2, 2))).toContainText('Árvore quase completa. Raiz é o menor.')
    await expect(page).toHaveURL(/#\/notes\/notes\/Heaps\.md$/)
  })

  // While a press lasts the panes keep their places (src/app/panes/press.ts). A drag ends the
  // press: WebKit sends no release and no click after one, and a pane opened next by the keyboard
  // still takes its place.
  test('a pane opened by the keyboard right after a drag in the tree takes its place', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Avulsa.md': 'Avulsa.\n',
      'notes/Pasta/Dentro.md': 'Dentro.\n',
      'notes/Grafos.md': 'Vértices.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()

    const tree = page.getByRole('tree', { name: 'Minhas notas' })
    const from = await tree.getByRole('treeitem', { name: 'Avulsa', exact: true }).boundingBox()
    const to = await tree.getByRole('treeitem', { name: 'Pasta', exact: true }).boundingBox()
    if (from === null || to === null) throw new Error('drag: a row is not on screen')
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 8, { steps: 4 })
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
    await page.mouse.up()
    await waitForFile(page, 'notes/Pasta/Avulsa.md', 'Avulsa.')

    await press(page, 'Mod+k')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await page.keyboard.type('>Novo painel')
    await expect(palette.getByRole('option', { name: 'Novo painel', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.keyboard.press('Enter')
    await expect(palette).toBeHidden()
    await expect(pane(page, 2, 2)).toBeVisible()
  })

  test('a task ticked in Tarefas beside its note updates the open note', async ({ app }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, { 'notes/Plano.md': 'Semana:\n\n- [ ] revisar heaps\n' })
    await go(page, noteHash('notes/Plano.md'))
    await expect(editorIn(page)).toBeVisible()
    await command(page, 'Novo painel')
    await expect(pane(page, 2, 2)).toBeVisible()
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Tarefas' })
      .click()
    const tasks = pane(page, 2, 2)
    await expect(tasks.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible()
    await tasks.getByRole('radio', { name: 'Por nota' }).click()

    await tasks.getByRole('checkbox', { name: 'revisar heaps', exact: true }).click()

    await waitForFile(page, 'notes/Plano.md', '- [x] revisar heaps')
    await expect(editorIn(pane(page, 1, 2)).getByRole('checkbox')).toBeChecked()
  })

  test('closing a pane moves text that could not be saved to another pane (P1)', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices.\n',
      'notes/Heaps.md': 'Árvore.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await openBeside(page, 'Heaps')
    const right = pane(page, 2, 2)
    await expect(editorIn(right)).toBeVisible()

    // Another program changes the note: the edit made here meets a conflict when it saves.
    await writeVaultFile(page, 'notes/Heaps.md', 'Árvore, versão de fora.\n')
    await typeAtEnd(page, editorIn(right), ' Minha linha que não pode sumir.')
    await expect(
      right.getByText('Esta nota mudou em outro lugar enquanto você editava'),
    ).toBeVisible()

    await right.getByRole('button', { name: 'Fechar painel' }).click()

    // One pane is left, and it shows the note with the text, in a tab of its own.
    await expect(page.getByRole('region', { name: /^Painel/ })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: /^Heaps/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /^Grafos/ })).toBeVisible()
    await expect(editorIn(page)).toContainText('Minha linha que não pode sumir.')
    expect(await fileText(page, 'notes/Heaps.md')).toBe('Árvore, versão de fora.\n')
  })

  test('opening a note that is open in another pane goes to that pane (P2)', async ({ app }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices.\n',
      'notes/Heaps.md': 'Árvore.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await openBeside(page, 'Heaps')
    await expect(pane(page, 2, 2)).toHaveAttribute('data-focused', '')

    await page.getByRole('tree').getByRole('treeitem', { name: 'Grafos' }).click()

    await expect(pane(page, 1, 2)).toHaveAttribute('data-focused', '')
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)
    await expect(page.getByRole('tab', { name: /^Grafos/ })).toHaveCount(1)
    await expect(editorIn(pane(page, 2, 2))).toContainText('Árvore.')
  })

  test('a pane change made before the address change is heard keeps that address', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices.\n',
      'notes/Heaps.md': 'Árvore.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await openBeside(page, 'Heaps')
    const left = pane(page, 1, 2)
    const right = pane(page, 2, 2)
    await expect(right).toHaveAttribute('data-focused', '')

    // The right pane goes to Tarefas and, in the same task (before the browser announces the new
    // address), the left pane takes the focus, as a screen that finishes loading may do.
    await page.evaluate(() => {
      location.hash = '#/tasks'
      document
        .querySelector('section[data-pane-id]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })

    await expect(left).toHaveAttribute('data-focused', '')
    await expect(right.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible()
    await expect(editorIn(left)).toContainText('Vértices.')
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)
  })

  test('a phone shows one pane and a switcher; widening brings the others back (P4)', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices.\n',
      'notes/Heaps.md': 'Árvore.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toBeVisible()
    await openBeside(page, 'Heaps')
    await expect(pane(page, 1, 2)).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(pane(page, 2, 2)).toBeVisible()
    await expect(pane(page, 1, 2)).toBeHidden()
    const switcher = page.getByRole('button', { name: 'Painéis: 2 de 2' })
    await switcher.click()
    await page.getByRole('menuitem', { name: '1. Grafos' }).click()
    await expect(pane(page, 1, 2)).toBeVisible()
    await expect(pane(page, 2, 2)).toBeHidden()
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)

    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(pane(page, 1, 2)).toBeVisible()
    await expect(pane(page, 2, 2)).toBeVisible()
    await expect(editorIn(pane(page, 2, 2))).toContainText('Árvore.')
  })

  test('back, forward and reload land on what was seen (P5)', async ({ app }) => {
    const { page } = app
    await app.open()
    await vaultWith(page, {
      'notes/Grafos.md': 'Vértices.\n',
      'notes/Heaps.md': 'Árvore.\n',
      'notes/Pilhas.md': 'LIFO.\n',
    })
    await go(page, noteHash('notes/Grafos.md'))
    await expect(editorIn(page)).toContainText('Vértices.')
    await openBeside(page, 'Heaps')
    const left = pane(page, 1, 2)
    const right = pane(page, 2, 2)
    await expect(editorIn(right)).toContainText('Árvore.')
    await go(page, noteHash('notes/Pilhas.md'))
    await expect(editorIn(right)).toContainText('LIFO.')

    await page.goBack()
    await expect(editorIn(right)).toContainText('Árvore.')
    await expect(right).toHaveAttribute('data-focused', '')
    await page.goBack()
    await expect(left).toHaveAttribute('data-focused', '')
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)
    await expect(editorIn(right)).toContainText('Árvore.')
    await page.goForward()
    await expect(right).toHaveAttribute('data-focused', '')
    await expect(page).toHaveURL(/#\/notes\/notes\/Heaps\.md$/)

    // Focusing a pane by clicking it replaces the entry instead of adding one.
    await editorIn(left).click()
    await expect(left).toHaveAttribute('data-focused', '')
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)

    // The device has it: it is written right after the click, and a reload a few milliseconds
    // later, faster than any hand, would come before it.
    const layout = `pane-layout:${await openVaultId(page)}`
    await expect
      .poll(async () => {
        const stored = (await readDeviceValue(page, layout)) as
          { focused?: string; panes?: { id: string; route: string }[] } | undefined
        return stored?.panes?.find((one) => one.id === stored.focused)?.route
      })
      .toBe('#/notes/notes/Grafos.md')
    await page.reload()
    await expect(pane(page, 1, 2)).toHaveAttribute('data-focused', '')
    await expect(editorIn(pane(page, 1, 2))).toContainText('Vértices.')
    await expect(editorIn(pane(page, 2, 2))).toContainText('Árvore.')
    await expect(page).toHaveURL(/#\/notes\/notes\/Grafos\.md$/)
  })
})
