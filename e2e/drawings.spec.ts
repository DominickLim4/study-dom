import type { Locator, Page } from '@playwright/test'
import {
  expect,
  holdVaultFileLock,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

// Drawings in the built app, on real browser storage: drawing and finding it after a reload,
// opening without writing (D1), two tabs on one drawing (D2), an unreadable file (D3), closing
// right after a stroke (D4), the keyboard inside the canvas (D5), the preview in a note, the
// theme, and no request leaving the app's own address (restriction 25).

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DRAWING = 'drawings/Fluxo.excalidraw'

/** A drawing as another Excalidraw writes it: other key order, its own fields, a version 2 file. */
const FOREIGN = `{
  "type": "excalidraw",
  "version": 2,
  "source": "https://excalidraw.com",
  "elements": [
    {
      "id": "box-1", "type": "rectangle", "x": 100, "y": 80, "width": 220, "height": 120,
      "angle": 0, "strokeColor": "#1e1e1e", "backgroundColor": "transparent",
      "fillStyle": "solid", "strokeWidth": 2, "strokeStyle": "solid", "roughness": 1,
      "opacity": 100, "groupIds": [], "frameId": null, "roundness": { "type": 3 },
      "seed": 1968410350, "version": 41, "versionNonce": 361174001, "isDeleted": false,
      "boundElements": [], "updated": 1700000000000, "link": null, "locked": false
    },
    {
      "id": "label-1", "type": "text", "x": 140, "y": 120, "width": 140, "height": 25,
      "angle": 0, "strokeColor": "#1e1e1e", "backgroundColor": "transparent",
      "fillStyle": "solid", "strokeWidth": 2, "strokeStyle": "solid", "roughness": 1,
      "opacity": 100, "groupIds": [], "frameId": null, "roundness": null,
      "seed": 1, "version": 3, "versionNonce": 2, "isDeleted": false, "boundElements": null,
      "updated": 1700000000000, "link": null, "locked": false, "text": "Busca em largura",
      "fontSize": 20, "fontFamily": 5, "textAlign": "left", "verticalAlign": "top",
      "containerId": null, "originalText": "Busca em largura", "autoResize": true,
      "lineHeight": 1.25
    }
  ],
  "appState": { "gridSize": 20, "viewBackgroundColor": "#ffffff" },
  "files": {}
}
`

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

/** Fails the test on any request that leaves the app's own address (restriction 25). */
function noOutsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

async function createVault(page: Page, files: Record<string, string> = {}): Promise<void> {
  await page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  if (Object.keys(files).length > 0) {
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

function drawingHash(path: string): string {
  return `#/desenhos/${path.split('/').map(encodeURIComponent).join('/')}`
}

function canvasOf(scope: Page | Locator): Locator {
  return scope.locator('.drawing-canvas .excalidraw')
}

/** Opens a drawing and waits for Excalidraw to be ready in it. */
async function openDrawing(page: Page, path: string): Promise<Locator> {
  await go(page, drawingHash(path))
  const canvas = canvasOf(page)
  await expect(canvas.locator('canvas.interactive')).toBeVisible({ timeout: 20_000 })
  return canvas
}

/**
 * Draws a rectangle with the keyboard's tool key and a drag, inside the canvas (clear of the
 * tool's properties panel on the left).
 */
async function drawRectangle(page: Page, canvas: Locator, at: { x: number; y: number }) {
  const box = await canvas.locator('canvas.interactive').boundingBox()
  if (box === null) throw new Error('no canvas')
  // A drag that ends outside the canvas can end outside the window too, where Playwright's Firefox
  // never delivers the release: Excalidraw would keep the pointer, and the next click would land
  // on the canvas instead of where it was aimed.
  if (at.x + 140 > box.width || at.y + 90 > box.height) {
    throw new Error(`a rectangle at ${String(at.x)},${String(at.y)} leaves the canvas`)
  }
  // A tab in the background may not run its animation frames, where Excalidraw applies the drag.
  await page.bringToFront()
  await canvas.focus()
  await page.keyboard.press('r')
  await page.mouse.move(box.x + at.x, box.y + at.y)
  await page.mouse.down()
  await page.mouse.move(box.x + at.x + 80, box.y + at.y + 50, { steps: 4 })
  await page.mouse.move(box.x + at.x + 140, box.y + at.y + 90, { steps: 4 })
  await page.mouse.up()
}

async function fileEntry(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = Object.entries(await vaultFiles(page))
      return files.find(([name]) => name.normalize('NFC') === path)?.[1]
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function elementsIn(page: Page, path: string): Promise<{ id: string; type: string }[]> {
  const entry = await fileEntry(page, path)
  if (entry === undefined) return []
  const text = entry.slice(entry.indexOf(' ') + 1)
  try {
    return (JSON.parse(text) as { elements: { id: string; type: string }[] }).elements
  } catch {
    return []
  }
}

async function rectangles(page: Page, path: string): Promise<number> {
  return (await elementsIn(page, path)).filter((element) => element.type === 'rectangle').length
}

test.describe('drawings', () => {
  test('creates a drawing, draws, finds it after a reload, with no request outside (25)', async ({
    app,
  }) => {
    const outside = noOutsideRequests(app)
    const { page } = app
    await app.open()
    await createVault(page)

    await press(page, 'Mod+k')
    await page.keyboard.type('>Novo desenho')
    await page.getByRole('option', { name: 'Novo desenho', exact: true }).click()
    await expect(page).toHaveURL(/#\/desenhos\/drawings\/Desenho\.excalidraw$/)
    const canvas = canvasOf(page)
    await expect(canvas.locator('canvas.interactive')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('heading', { level: 1, name: 'Desenho' })).toBeVisible()

    await drawRectangle(page, canvas, { x: 520, y: 150 })
    // Text, so Excalidraw's own font is loaded (from the app, not from its CDN).
    await canvas.focus()
    await page.keyboard.press('t')
    const box = await canvas.locator('canvas.interactive').boundingBox()
    if (box === null) throw new Error('no canvas')
    await page.mouse.click(box.x + 560, box.y + 400)
    // Keys typed before the text box exists would reach the canvas as tool shortcuts.
    await expect(canvas.locator('textarea.excalidraw-wysiwyg')).toBeFocused()
    await page.keyboard.type('Pilha')
    await page.keyboard.press('Escape')

    await expect
      .poll(() => elementsIn(page, 'drawings/Desenho.excalidraw'), { timeout: 10_000 })
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'rectangle' }),
          expect.objectContaining({ type: 'text' }),
        ]),
      )
    await expect(page.locator('.drawing-status')).toHaveText(/^Salvo/)

    await page.reload()
    await expect(canvasOf(page).locator('canvas.interactive')).toBeVisible({ timeout: 20_000 })
    expect(await rectangles(page, 'drawings/Desenho.excalidraw')).toBe(1)
    expect(outside).toEqual([])
  })

  test('opening, panning, zooming, selecting and closing write nothing (D1)', async ({ app }) => {
    const { page } = app
    await app.open()
    await createVault(page, { [DRAWING]: FOREIGN })
    const before = await fileEntry(page, DRAWING)

    const canvas = await openDrawing(page, DRAWING)
    const box = await canvas.locator('canvas.interactive').boundingBox()
    if (box === null) throw new Error('no canvas')
    // Select the box, pan with the wheel, zoom in, select nothing, then leave.
    await page.mouse.click(box.x + 4, box.y + 4)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 240)
    await press(page, 'Mod+=')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(2500)
    await go(page, '#/')
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await page.waitForTimeout(500)

    expect(await fileEntry(page, DRAWING)).toBe(before)
  })

  test('two tabs drawing at once: the later save meets a conflict and can keep both (D2)', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await createVault(page, { [DRAWING]: FOREIGN })
    const first = await openDrawing(page, DRAWING)
    const other = await app.newTab()
    const second = await openDrawing(other, DRAWING)

    // Both draw before either saves. A save waits a second after the last change, which a slow
    // machine can spend between the two drawings (the second tab would then just follow the
    // first): the file is held as a write in progress would hold it until both have drawn.
    const release = await holdVaultFileLock(page, DRAWING)
    await drawRectangle(page, first, { x: 480, y: 300 })
    await drawRectangle(other, second, { x: 680, y: 300 })
    await expect(page.locator('.drawing-status')).not.toHaveText(/^Salvo/)
    await expect(other.locator('.drawing-status')).not.toHaveText(/^Salvo/)
    await release()

    const banner = 'Este desenho mudou em outro lugar'
    await expect
      .poll(
        async () =>
          (await page.getByText(banner).count()) + (await other.getByText(banner).count()),
        { timeout: 10_000 },
      )
      .toBe(1)
    const conflicted = (await page.getByText(banner).count()) === 1 ? page : other
    const conflictedCanvas = conflicted === page ? first : second
    // The canvas stays usable meanwhile, and nothing more is written. (The banner makes the
    // canvas shorter: the rectangle goes beside the others, not below them.)
    await drawRectangle(conflicted, conflictedCanvas, { x: 280, y: 300 })
    await conflicted.waitForTimeout(1500)
    expect(await rectangles(page, DRAWING)).toBe(2)

    await conflicted.getByRole('button', { name: 'Manter as duas' }).click()
    await expect(conflicted.getByText(banner)).toBeHidden()
    const files = Object.keys(await vaultFiles(page))
    const copy = files.find((name) => name.startsWith('drawings/Fluxo (conflito '))
    expect(copy).toBeDefined()
    expect(await rectangles(page, copy ?? '')).toBe(3)
    expect(await rectangles(page, DRAWING)).toBe(2)
    // The tab that kept both now shows the other version.
    await expect(conflicted.locator('.drawing-status')).toHaveText(/^Salvo/)
  })

  test('an unreadable or newer drawing opens read-only and is never rewritten (D3)', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    const broken = 'drawings/Quebrado.excalidraw'
    const newer = 'drawings/Futuro.excalidraw'
    await createVault(page, {
      [broken]: '{"type":"excalidraw","elements":[',
      [newer]: '{"type":"excalidraw","version":9,"elements":[]}',
    })
    const before = await vaultFiles(page)

    await go(page, drawingHash(broken))
    await expect(page.getByText('Não foi possível abrir este desenho')).toBeVisible()
    await expect(page.getByText(/o conteúdo não é JSON válido/)).toBeVisible()
    await expect(canvasOf(page)).toHaveCount(0)
    await go(page, drawingHash(newer))
    await expect(page.getByText(/versão mais nova do Excalidraw/)).toBeVisible()
    await expect(canvasOf(page)).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(await vaultFiles(page)).toEqual(before)
  })

  test('closing the tab right after a stroke keeps the stroke (D4)', async ({ app }) => {
    const { page } = app
    await app.open()
    await createVault(page, { [DRAWING]: FOREIGN })
    const canvas = await openDrawing(page, DRAWING)
    await drawRectangle(page, canvas, { x: 480, y: 300 })
    // Another page keeps the browser profile open, as other tabs would.
    const keeper = await app.context.newPage()
    await keeper.goto(`${app.server.origin}/blank`)
    await page.close()

    const next = await app.newTab()
    await expect(next.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(() => rectangles(next, DRAWING), { timeout: 15_000 }).toBe(2)
  })

  test('keys in the canvas are Excalidraw’s; the palette and Escape still work (D5)', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await createVault(page, { [DRAWING]: FOREIGN })
    const canvas = await openDrawing(page, DRAWING)
    await canvas.focus()

    // Single keys pick Excalidraw's tools; none of them reaches the app.
    await page.keyboard.press('r')
    await expect(canvas.locator('[data-testid="toolbar-rectangle"]')).toBeChecked()
    await page.keyboard.press('Escape')
    // Excalidraw's own command palette does not open over the app.
    await press(page, 'Mod+/')
    await expect(page.locator('.command-palette-dialog')).toHaveCount(0)

    // The app's palette opens from inside the canvas, and Excalidraw does not take the key.
    await canvas.focus()
    await press(page, 'Mod+k')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await expect(palette).toBeVisible()
    await expect(
      page.locator('.excalidraw .ElementLinkDialog, .excalidraw .hyperlink'),
    ).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()

    // Escape with nothing to cancel in Excalidraw gives the keyboard back to the pane.
    await canvas.focus()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { level: 1, name: 'Fluxo' })).toBeFocused()
  })

  test('a note shows its drawing, which opens beside it; both follow the theme', async ({
    app,
  }) => {
    const outside = noOutsideRequests(app)
    const { page } = app
    await app.open()
    await createVault(page, {
      [DRAWING]: FOREIGN,
      'notes/Grafos.md': 'Percurso:\n\n![[Fluxo.excalidraw]]\n',
    })
    const files = await vaultFiles(page)
    await go(page, '#/notes/notes/Grafos.md')
    const preview = page.getByRole('img', { name: 'Desenho Fluxo.excalidraw' })
    await expect(preview.locator('svg')).toBeVisible({ timeout: 20_000 })

    await preview.click()
    const right = page.getByRole('region', { name: /^Painel 2 de 2: Fluxo$/ })
    await expect(right.locator('.drawing-canvas canvas.interactive')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByRole('region', { name: /^Painel 1 de 2: Grafos$/ })).toBeVisible()

    // Maximizing and restoring the pane keeps the same canvas (no remount), and clicking the
    // preview again goes to the pane that shows the drawing instead of opening a third.
    await right.locator('.drawing-canvas').evaluate((element) => {
      ;(element as HTMLElement).dataset['kept'] = 'yes'
    })
    await right.getByRole('button', { name: 'Maximizar painel' }).click()
    await right.getByRole('button', { name: 'Restaurar painéis' }).click()
    await expect(right.locator('.drawing-canvas')).toHaveAttribute('data-kept', 'yes')
    await preview.click()
    await expect(page.getByRole('region', { name: /^Painel \d de 2:/ })).toHaveCount(2)

    const theme = () => page.evaluate(() => document.documentElement.dataset['theme'])
    const before = await theme()
    await expect(right.locator('.excalidraw')).toHaveClass(
      before === 'dark' ? /theme--dark/ : /^(?!.*theme--dark)/,
    )
    await press(page, 'Mod+k')
    await page.keyboard.type('>Alternar tema')
    await page.getByRole('option', { name: 'Alternar tema', exact: true }).click()
    await expect.poll(theme).not.toBe(before)
    await expect(right.locator('.excalidraw')).toHaveClass(
      before === 'dark' ? /^(?!.*theme--dark)/ : /theme--dark/,
    )

    await page.waitForTimeout(1500)
    expect(await vaultFiles(page)).toEqual(files)
    expect(outside).toEqual([])
  })

  test('the / menu of a note creates a drawing, embeds it and opens it beside', async ({ app }) => {
    const { page } = app
    await app.open()
    await createVault(page, { 'notes/Grafos.md': 'Vértices.\n' })
    await go(page, '#/notes/notes/Grafos.md')
    const text = page.getByRole('textbox', { name: /^Texto da nota/ })
    await expect(text).toBeVisible()
    const line = text.locator('p').last()
    const box = await line.boundingBox()
    if (box === null) throw new Error('no paragraph')
    await page.mouse.click(box.x + box.width - 1, box.y + box.height - 4)
    await page.keyboard.press('Enter')
    await page.keyboard.type('/desenho')
    const blocks = page.getByRole('listbox', { name: 'Inserir bloco' })
    await expect(blocks.getByRole('option', { name: /^Desenho/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.keyboard.press('Enter')

    const right = page.getByRole('region', { name: /^Painel 2 de 2: Desenho$/ })
    await expect(right.locator('.drawing-canvas canvas.interactive')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByRole('img', { name: 'Desenho Desenho.excalidraw' })).toBeVisible()
    await expect
      .poll(async () =>
        (await fileEntry(page, 'notes/Grafos.md'))?.includes('![[Desenho.excalidraw]]'),
      )
      .toBe(true)
    expect(await elementsIn(page, 'drawings/Desenho.excalidraw')).toEqual([])

    // "Novo" makes drawings too, where the app keeps them.
    await page.getByRole('button', { name: 'Novo', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Desenho', exact: true }).click()
    await expect(page).toHaveURL(/#\/desenhos\/drawings\/Desenho%202\.excalidraw$/)
  })
})
