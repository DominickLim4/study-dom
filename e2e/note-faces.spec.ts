import type { Locator, Page } from '@playwright/test'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'

// A note's own fonts and the size of its blocks, from the selection's bar and the note's "⋯"
// menu, on the built app: the file changes only in the line of the key (N1), the choice survives
// a reload, "Usar o padrão" gives back the file as it was, a face is never part of the first load
// and works offline once "Baixar tudo" ran (N4).

const greeting = /^Bo(m dia|a tarde|a noite)\./

// CRLF, a byte order mark, a comment, odd quoting and a body the editor would write otherwise:
// none of it may change when a font is picked.
const ORIGINAL = [
  '\uFEFF---',
  'id: 01JF0000000000000000000009',
  'tags: [fontes, "tipografia"] # escolhidas à mão',
  '---',
  '# Fontes',
  '',
  'Um parágrafo para _selecionar_.',
  '',
  '',
  'Outro parágrafo.  ',
  '',
].join('\r\n')
const WITH_TITLE_FACE = ORIGINAL.replace('à mão\r\n---', 'à mão\r\nfont-title: fraunces\r\n---')

const FACE_FILES =
  /bodoni|fraunces|newsreader|bricolage|nunito|quicksand|fredoka|comfortaa|cormorant|playfair|eb-garamond|dm-serif|caveat/u

async function createVault(app: AppFixture, files: Record<string, string>): Promise<void> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await app.open()
}

function editor(page: Page): Locator {
  return page.getByRole('textbox', { name: /^Texto da nota/u })
}

async function openNote(page: Page, path: string): Promise<void> {
  await page.evaluate(
    (hash) => {
      location.hash = hash
    },
    `#/notes/${path.split('/').map(encodeURIComponent).join('/')}`,
  )
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, '')
  await expect(page.locator('h1.note-title')).toHaveText(title)
  await expect(editor(page)).toBeVisible()
}

/**
 * The text of a vault file, every byte of it: a byte order mark is kept (reading a File as text
 * would drop it). A save running meanwhile can replace the file under the read; it is retried.
 */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.evaluate(async (filePath) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('study-dom')
        const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
        let dir = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
        const parts = filePath.split('/')
        const name = parts.pop() ?? ''
        try {
          for (const part of parts) dir = await dir.getDirectoryHandle(part)
          const file = await (await dir.getFileHandle(name)).getFile()
          return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer())
        } catch (error) {
          if (error instanceof DOMException && error.name === 'NotFoundError') return undefined
          throw error
        }
      }, path)
    } catch (error) {
      if (attempt >= 5 || !/NotFoundError|NotReadableError/u.test(String(error))) throw error
      await page.waitForTimeout(100)
    }
  }
}

/** Selects the whole text of the block of the editor that holds `text`, and waits for the bar. */
async function selectBlock(page: Page, selector: string, text: string): Promise<Locator> {
  const block = editor(page).locator(selector, { hasText: text }).first()
  await block.click()
  await block.selectText()
  const bar = page.getByRole('toolbar', { name: 'Formatação' })
  await expect(bar).toBeVisible()
  return bar
}

/** Whether the page has a face of `family` loaded (not just declared). */
function faceLoaded(page: Page, family: string): Promise<boolean> {
  return page.evaluate(
    (name) =>
      [...document.fonts].some((face) => face.family.includes(name) && face.status === 'loaded'),
    family,
  )
}

/** Files of the app this page fetched whose names are those of the faces loaded on demand. */
function faceFilesFetched(page: Page): Promise<string[]> {
  return page.evaluate(
    (pattern) =>
      performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => new RegExp(pattern, 'u').test(url)),
    FACE_FILES.source,
  )
}

test.describe('fonts and sizes of a note', () => {
  test('the bar picks the titles font touching one line, the "⋯" menu gives the default back, and the bar sets a size', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app, { 'notes/Fontes.md': ORIGINAL })
    // The first load fetched none of the faces a note may pick.
    expect(await faceFilesFetched(page)).toEqual([])
    await openNote(page, 'notes/Fontes.md')
    const note = page.locator('article.note')
    await expect(note).not.toHaveAttribute('data-title-face')

    // A heading: the bar offers the font of the note's titles.
    const bar = await selectBlock(page, 'h1', 'Fontes')
    await bar.getByRole('button', { name: 'Fonte dos títulos desta nota: Jost' }).click()
    const menu = page.getByRole('menu')
    await expect(menu.getByText('Vale para todos os títulos da nota.')).toBeVisible()
    await menu.getByRole('menuitemradio', { name: 'Fraunces' }).click()
    await expect(editor(page)).toBeFocused()
    await expect(note).toHaveAttribute('data-title-face', 'fraunces')
    await expect.poll(() => fileText(page, 'notes/Fontes.md')).toBe(WITH_TITLE_FACE)

    // A reload keeps it, drawn in the face itself.
    await app.open()
    await openNote(page, 'notes/Fontes.md')
    await expect(note).toHaveAttribute('data-title-face', 'fraunces')
    const heading = editor(page).locator('h1')
    expect(await heading.evaluate((element) => getComputedStyle(element).fontFamily)).toContain(
      'Fraunces',
    )
    await expect.poll(() => faceLoaded(page, 'Fraunces')).toBe(true)

    // "Usar o padrão" from the note's own menu: the file is as it was, byte for byte.
    await page.getByRole('button', { name: 'Mais ações: Fontes' }).click()
    await page.getByRole('menuitem', { name: 'Fonte dos títulos' }).click()
    await page.getByRole('menuitemradio', { name: /^Usar o padrão/u }).click()
    await expect(note).not.toHaveAttribute('data-title-face')
    await expect.poll(() => fileText(page, 'notes/Fontes.md')).toBe(ORIGINAL)

    // A paragraph: the bar names the text font, and makes the block a Título 2.
    const again = await selectBlock(page, 'p', 'Um parágrafo')
    await expect(
      again.getByRole('button', { name: 'Fonte do texto desta nota: Jost' }),
    ).toBeVisible()
    await again.getByRole('button', { name: 'Tamanho: Texto' }).click()
    await page.getByRole('menuitemradio', { name: 'Título 2' }).click()
    await expect(editor(page).locator('h2')).toHaveText('Um parágrafo para selecionar.')
    await expect
      .poll(() => fileText(page, 'notes/Fontes.md'))
      .toContain('\n## Um parágrafo para *selecionar*.\n')
    await expect(
      page.getByRole('toolbar', { name: 'Formatação' }).getByRole('button', {
        name: 'Tamanho: Título 2',
      }),
    ).toBeVisible()
  })

  test('the size menu works from the keyboard and Escape goes back to its button', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app, { 'notes/Teclado.md': 'Linha um.\n\nLinha dois.\n' })
    await openNote(page, 'notes/Teclado.md')
    await selectBlock(page, 'p', 'Linha um')
    await page.keyboard.press('Alt+F10')
    const bar = page.getByRole('toolbar', { name: 'Formatação' })
    await expect(bar.getByRole('button', { name: 'Negrito' })).toBeFocused()
    // End goes to the last button, "Virar cartão"; the font and the size come before it.
    await page.keyboard.press('End')
    await expect(bar.getByRole('button', { name: 'Virar cartão' })).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    const fonts = bar.getByRole('button', { name: 'Fonte do texto desta nota: Jost' })
    await expect(fonts).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    const size = bar.getByRole('button', { name: 'Tamanho: Texto' })
    await expect(size).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
    await expect(size).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitemradio', { name: 'Texto' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitemradio', { name: 'Título 1' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(editor(page)).toBeFocused()
    await expect.poll(() => fileText(page, 'notes/Teclado.md')).toBe('# Linha um.\n\nLinha dois.\n')
  })

  test('the title keeps its lines while the save state changes under typing', async ({ app }) => {
    // Jost titles are wide enough that "teste da fiap dominick" fit beside "Não salvo" and
    // wrapped beside "Salvo às 14:32": the title jumped between one and two lines as one typed.
    const { page } = app
    await page.setViewportSize({ width: 1440, height: 900 })
    await createVault(app, {
      'notes/teste da fiap dominick.md':
        '---\nfont-title: jost\nfont-text: jost\n---\nUm texto qualquer.\n',
    })
    await openNote(page, 'notes/teste da fiap dominick.md')
    const title = page.locator('h1.note-title')
    await expect(title).toHaveCSS('font-family', /Jost/u)
    await page.evaluate(() => {
      const element = document.querySelector('h1.note-title')
      if (element === null) throw new Error('no title')
      const heights = new Set<number>()
      Object.assign(window, { titleHeights: heights })
      new ResizeObserver(() => {
        heights.add(Math.round(element.getBoundingClientRect().height))
      }).observe(element)
    })
    const status = page.locator('.note-status')
    await editor(page).locator('p').click()
    // From "Salvo" through "Não salvo" and "Salvando…" to "Salvo às 14:32".
    await page.keyboard.type(' mais', { delay: 30 })
    await expect(status).toHaveText(/^Salvo às /u)
    await expect.poll(() => fileText(page, 'notes/teste da fiap dominick.md')).toContain('mais')

    const heights = await page.evaluate(() => [
      ...(window as unknown as { titleHeights: Set<number> }).titleHeights,
    ])
    // One height the whole time, and it is one line of the title.
    expect(heights).toHaveLength(1)
    const lineHeight = await title.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).lineHeight),
    )
    expect(heights[0]).toBeLessThan(lineHeight * 1.5)
  })

  test('a face a note picked works offline after "Baixar tudo"', async ({ app }) => {
    test.setTimeout(180_000)
    const { page } = app
    await createVault(app, {
      'notes/Longe.md':
        '---\nfont-title: newsreader\nfont-text: bricolage\n---\n# Longe\n\nSem rede.\n',
    })
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
      timeout: 30_000,
    })
    // The first load fetched none of the faces a note may pick.
    expect(await faceFilesFetched(page)).toEqual([])

    await page.evaluate(() => {
      location.hash = '#/configuracoes/dados'
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Dados' })).toBeVisible()
    const download = page.getByRole('button', { name: /^Baixar tudo para uso offline/u })
    await expect(download).toBeVisible({ timeout: 20_000 })
    await download.click()
    await expect(page.getByText('Tudo baixado: todas as partes funcionam sem rede.')).toBeVisible({
      timeout: 90_000,
    })

    app.server.setReachable(false)
    await app.context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await openNote(page, 'notes/Longe.md')
    await expect(editor(page)).toContainText('Sem rede.')
    await expect.poll(() => faceLoaded(page, 'Newsreader'), { timeout: 10_000 }).toBe(true)
    await expect.poll(() => faceLoaded(page, 'Bricolage'), { timeout: 10_000 }).toBe(true)
  })
})
