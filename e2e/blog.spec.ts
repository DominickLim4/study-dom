import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { expect, test, vaultFiles } from './app/fixtures'

// The blog in the built app: configured from its dialog, two posts written in the notes editor
// with the post bar (one published with labels and a pasted image, one left a draft), the archive
// and label counts of what is published, a post's own page, a label's filter in the address (back
// goes back), and "Exportar como site": the .zip holds the published post, its image and its
// pages, and nothing of the draft.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DRAFT_TEXT = 'TEXTO-SO-DO-RASCUNHO'
const DRAFT_TITLE = 'Rascunho secreto'

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

function postBar(page: Page) {
  return page.getByRole('region', { name: 'Post do blog' })
}

/** The vault's files without the storage's time stamp in front of each text. */
async function files(page: Page): Promise<Record<string, string>> {
  const all = await vaultFiles(page)
  return Object.fromEntries(
    Object.entries(all).map(([path, text]) => [path.normalize('NFC'), text.replace(/^\d+ /u, '')]),
  )
}

async function waitForPost(page: Page, check: (texts: string[]) => boolean) {
  await expect
    .poll(
      async () => {
        const all = await files(page)
        return check(
          Object.entries(all)
            .filter(([path]) => path.startsWith('blog/') && path !== 'blog/blog.md')
            .map(([, text]) => text),
        )
      },
      { timeout: 8000 },
    )
    .toBe(true)
}

/** Pastes (or drops) a small PNG made on a canvas into the editor, as the notes' tests do. */
async function pasteImage(page: Page, name: string) {
  await editor(page).evaluate(async (element, fileName) => {
    const canvas = document.createElement('canvas')
    canvas.width = 8
    canvas.height = 8
    const context = canvas.getContext('2d')
    if (context) {
      context.fillStyle = '#1b6e66'
      context.fillRect(0, 0, 8, 8)
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png')
    })
    if (blob === null) throw new Error('no image')
    const data = new DataTransfer()
    data.items.add(new File([blob], fileName, { type: 'image/png' }))
    const paste = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    })
    if (paste.clipboardData?.files.length === 1) {
      element.dispatchEvent(paste)
      return
    }
    const paragraph = element.querySelector('p')?.getBoundingClientRect()
    element.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: data,
        clientX: (paragraph?.right ?? 0) - 2,
        clientY: (paragraph?.bottom ?? 0) - 4,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, name)
}

async function addLabel(page: Page, label: string) {
  const field = postBar(page).getByRole('combobox', { name: 'Marcadores' })
  await field.fill(label)
  await field.press('Enter')
  await expect(postBar(page).getByRole('list', { name: 'Marcadores' })).toContainText(label)
}

test.describe('blog', () => {
  test('configure, write a post and a draft, browse, filter and export the site', async ({
    app,
  }, testInfo) => {
    const page = app.page
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // The blog, before anything is written.
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Blog' })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Meu blog' })).toBeVisible()
    await expect(page.getByText('Nenhum post publicado ainda.')).toBeVisible()

    // Configurar blog.
    await page.getByRole('button', { name: 'Mais ações do blog' }).click()
    await page.getByRole('menuitem', { name: 'Configurar blog' }).click()
    const settings = page.getByRole('dialog', { name: 'Configurar blog' })
    await settings.getByLabel('Nome do blog').fill('Diário de bordo')
    await settings.getByLabel('Descrição').fill('Anotações de quem estuda')
    await settings.getByLabel('Autor').fill('Ana Teste')
    await settings.getByLabel('Sobre').fill('Estudo **sistemas**.')
    await settings.getByRole('button', { name: 'Salvar' }).click()
    await expect(settings).toBeHidden()
    await expect(page.getByRole('heading', { level: 1, name: 'Diário de bordo' })).toBeVisible()
    expect((await files(page))['blog/blog.md']).toContain('author: "Ana Teste"')

    // A post, published, with two labels and an image.
    await page.getByRole('button', { name: 'Novo post' }).click()
    const title = postBar(page).getByRole('textbox', { name: 'Título do post' })
    await expect(title).toBeFocused()
    await title.fill('Primeiro post')
    await addLabel(page, 'Rust')
    await addLabel(page, 'Web')
    await postBar(page).getByRole('radio', { name: 'Publicado no blog' }).click()
    await editor(page).click()
    await page.keyboard.type('Texto publicado do primeiro post.')
    await pasteImage(page, 'figura do post.png')
    await waitForPost(page, (texts) =>
      texts.some(
        (text) =>
          text.includes('title: "Primeiro post"') &&
          text.includes('labels: ["Rust","Web"]') &&
          text.includes('draft: false') &&
          text.includes('![[figura do post.png]]'),
      ),
    )
    await expect(page.getByRole('heading', { level: 1, name: 'Primeiro post' })).toBeVisible()

    // A draft, from the "Novo" menu, sharing one label.
    await page.getByRole('button', { name: 'Novo', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Post do blog' }).click()
    await expect(title).toBeFocused()
    await title.fill(DRAFT_TITLE)
    await addLabel(page, 'Rust')
    await editor(page).click()
    await page.keyboard.type(DRAFT_TEXT)
    await waitForPost(page, (texts) =>
      texts.some((text) => text.includes(DRAFT_TEXT) && text.includes('draft: true')),
    )

    // The blog: the published post in the column, the draft only in its own box.
    await postBar(page).getByRole('link', { name: 'Ver no blog' }).click()
    await expect(page.getByText('Rascunho: só você vê este post.')).toBeVisible()
    await page.getByRole('link', { name: 'Diário de bordo' }).click()
    const main = page.getByRole('region', { name: 'Postagens' })
    await expect(main.getByRole('heading', { level: 3, name: 'Primeiro post' })).toBeVisible()
    await expect(main).not.toContainText(DRAFT_TITLE)
    const sidebar = page.getByRole('complementary', { name: 'Barra lateral do blog' })
    const drafts = sidebar.locator('.bl-drafts-box')
    await expect(drafts).toContainText(DRAFT_TITLE)
    await expect(drafts).toContainText('(1)')
    await expect(main.locator('.bl-post-body img')).toBeVisible()
    await expect(main).toContainText('Postado por Ana Teste às')

    // Archive and labels count only what is published.
    const archive = sidebar.locator('.bl-box').filter({ hasText: 'Arquivo do blog' })
    await expect(archive.locator('summary').first()).toHaveText(
      `${String(new Date().getFullYear())} (1)`,
    )
    const labels = sidebar.locator('.bl-box').filter({ hasText: 'Marcadores' })
    await expect(labels.getByRole('listitem')).toHaveText(['Rust (1)', 'Web (1)'])

    // A post's own page.
    await main.getByRole('link', { name: 'Primeiro post' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Primeiro post' })).toBeVisible()
    await expect(
      page.getByRole('region', { name: 'Postagens' }).getByRole('link', { name: 'Web' }),
    ).toBeVisible()

    // A label's filter is in the address; back goes back.
    await labels.getByRole('link', { name: 'Web' }).click()
    await expect(page).toHaveURL(/#\/blog\?marcador=Web$/u)
    await expect(page.getByText('Postagens com o marcador “Web”')).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'Primeiro post' })).toBeVisible()

    // Exportar como site.
    await page.getByRole('button', { name: 'Mais ações do blog' }).click()
    await page.getByRole('menuitem', { name: 'Exportar como site' }).click()
    const exporting = page.getByRole('dialog', { name: 'Exportar como site' })
    await expect(exporting).toContainText('1 post publicado')
    await expect(exporting).toContainText('1 rascunho fica de fora.')
    await exporting.getByRole('radio', { name: 'Madrugada' }).check()
    const downloading = page.waitForEvent('download')
    await exporting.getByRole('button', { name: 'Baixar .zip' }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^diario-de-bordo-\d{4}-\d{2}-\d{2}\.zip$/u)
    const zipPath = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(zipPath)
    const unzipped = unzipSync(new Uint8Array(await readFile(zipPath)))
    const names = Object.keys(unzipped).sort()
    const today = /\d{4}-\d{2}/u.exec(names.find((name) => name.startsWith('archive/')) ?? '')?.[0]
    expect(names).toEqual([
      `archive/${String(today)}.html`,
      'images/figura-do-post.png',
      'index.html',
      'labels/rust.html',
      'labels/web.html',
      expect.stringMatching(/^posts\/\d{4}-\d{2}-\d{2}-primeiro-post\.html$/u) as unknown as string,
      'style.css',
    ])
    const decoder = new TextDecoder()
    for (const [name, bytes] of Object.entries(unzipped)) {
      const text = decoder.decode(bytes)
      expect(text, name).not.toContain(DRAFT_TEXT)
      expect(text, name).not.toContain(DRAFT_TITLE)
      expect(text, name).not.toMatch(/<script/iu)
    }
    const index = decoder.decode(unzipped['index.html'])
    expect(index).toContain('<img src="images/figura-do-post.png"')
    expect(index).toContain('Diário de bordo')
    expect(decoder.decode(unzipped['style.css'])).toContain('--sheet: #191a28;')
    expect(unzipped['images/figura-do-post.png']?.subarray(1, 4)).toEqual(
      new Uint8Array([0x50, 0x4e, 0x47]),
    )
  })
})
