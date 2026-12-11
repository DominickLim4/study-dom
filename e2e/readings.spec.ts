import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'
import { pressShortcut } from './app/keys'

// Leituras in the built app: a reading written by hand with a link that is not http(s) is listed
// without a way to open it; "Nova leitura" writes a note with `type: reading`; moving it on
// rewrites only its `status` line; marking it as read records "studied" by its id; the palette
// opens the form from anywhere and finds a reading by name, opening the queue at it; "Novo" has
// "Leitura"; the annotation is an ordinary note. No request leaves the app's address (the app
// never fetches a reading's link).

const greeting = /^Bo(m dia|a tarde|a noite)\./

function outsideRequests(app: AppFixture): string[] {
  const outside: string[] = []
  app.context.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('data:') || url.startsWith('blob:')) return
    if (new URL(url).origin !== app.server.origin) outside.push(url)
  })
  return outside
}

/** The vault's files; a walk that met a file being replaced (a write in progress) is tried again. */
async function settledFiles(page: Page): Promise<Record<string, string>> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await vaultFiles(page)
    } catch (error) {
      if (attempt >= 5) throw error
    }
  }
}

/** The text of the vault's file at `path`, without the modification time vaultFiles adds. */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  const entry = (await settledFiles(page))[path]
  return entry?.slice(entry.indexOf(' ') + 1)
}

async function readingFile(page: Page, title: string): Promise<[string, string]> {
  const files = await settledFiles(page)
  for (const [path, entry] of Object.entries(files)) {
    const text = entry.slice(entry.indexOf(' ') + 1)
    if (path.startsWith('reading/') && text.includes(`title: "${title}"`)) return [path, text]
  }
  throw new Error(`no reading "${title}" in ${Object.keys(files).join(', ')}`)
}

test.describe('leituras', () => {
  test('a reading added, moved on, read, and its annotation opened', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await writeVaultFile(
      page,
      'reading/Palestra.md',
      '---\ntype: reading\nid: 01JQ00000000000000000000AA\ntitle: "Palestra estranha"\nurl: "javascript:alert(1)"\nkind: video\nstatus: quero\nadded: 2026-12-01\n---\nAnotação.\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // ---- the queue, from the sidebar ----------------------------------------------------------
    await page.getByRole('link', { name: 'Leituras', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Leituras' })).toBeVisible()
    const wanted = page.getByRole('region', { name: /^Quero ler/ })
    await expect(wanted.getByRole('link', { name: 'Palestra estranha' })).toBeVisible()
    await expect(wanted.getByText('Link ignorado: não é http nem https')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Abrir o link/ })).toHaveCount(0)

    // ---- Nova leitura -------------------------------------------------------------------------
    await page.getByRole('button', { name: 'Nova leitura' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
    await dialog.getByRole('textbox', { name: /^Título/ }).fill('Grafos para iniciantes')
    await dialog.getByRole('textbox', { name: /^Link/ }).fill('https://example.org/grafos')
    await dialog.getByRole('radio', { name: 'Vídeo' }).click()
    await dialog.getByRole('button', { name: 'Criar leitura' }).click()
    await expect(dialog).toBeHidden()
    const row = wanted.getByRole('listitem').filter({ hasText: 'Grafos para iniciantes' })
    await expect(row).toBeVisible()
    const link = row.getByRole('link', { name: 'Abrir o link (example.org, em outra aba)' })
    await expect(link).toHaveAttribute('href', 'https://example.org/grafos')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    const [path, created] = await readingFile(page, 'Grafos para iniciantes')
    expect(created).toMatch(
      /^---\ntype: reading\nid: [0-9A-HJKMNP-TV-Z]{26}\ntitle: "Grafos para iniciantes"\nurl: "https:\/\/example\.org\/grafos"\nkind: video\nstatus: quero\nadded: \d{4}-\d{2}-\d{2}\n---\n/u,
    )
    const id = /\nid: (\w+)\n/u.exec(created)?.[1] ?? ''

    // ---- moved on: only the status line changes -----------------------------------------------
    await page.getByRole('button', { name: 'Começar: Grafos para iniciantes' }).click()
    const reading = page.getByRole('region', { name: /^Lendo/ })
    await expect(reading.getByRole('link', { name: 'Grafos para iniciantes' })).toBeVisible()
    await expect
      .poll(() => fileText(page, path))
      .toBe(created.replace('status: quero', 'status: lendo'))

    // ---- read: the event log says it was studied ----------------------------------------------
    await page.getByRole('button', { name: 'Marcar como lido: Grafos para iniciantes' }).click()
    const read = page.getByRole('region', { name: /^Lidos/ })
    await expect(read.getByRole('link', { name: 'Grafos para iniciantes' })).toBeVisible()
    await expect
      .poll(() => fileText(page, path))
      .toBe(created.replace('status: quero', 'status: lido'))
    await expect
      .poll(async () =>
        Object.entries(await settledFiles(page)).some(
          ([file, entry]) =>
            file.startsWith('.studydom/log/') &&
            entry.includes('"type":"studied"') &&
            entry.includes(`"note":"${id}"`),
        ),
      )
      .toBe(true)

    // ---- the annotation is a note -------------------------------------------------------------
    await read.getByRole('link', { name: 'Grafos para iniciantes' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page).toHaveURL(/#\/notes\/reading\//u)

    expect(outside).toEqual([])
  })

  test('the palette opens "Nova leitura" from anywhere', async ({ app }) => {
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('Nova leitura')
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
    await expect(dialog).toBeVisible()
    // A link that is not http(s) is refused before anything is written.
    await dialog.getByRole('textbox', { name: /^Título/ }).fill('Truque')
    await dialog.getByRole('textbox', { name: /^Link/ }).fill('data:text/html,oi')
    await dialog.getByRole('button', { name: 'Criar leitura' }).click()
    await expect(dialog.getByText('Use um link que comece com https:// ou http://.')).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: /^Link/ })).toBeFocused()
    expect(Object.keys(await settledFiles(page)).some((file) => file.startsWith('reading/'))).toBe(
      false,
    )
  })

  test('the palette finds a reading by name and opens the queue at it; Novo has Leitura', async ({
    app,
  }) => {
    const { page } = app
    await app.open()
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    for (let n = 0; n < 25; n++) {
      await writeVaultFile(
        page,
        `reading/Item ${String(n)}.md`,
        `---\ntype: reading\ntitle: "Item ${String(n)}"\nstatus: quero\n---\n`,
      )
    }
    // A reading is known by its frontmatter, wherever its note is.
    await writeVaultFile(
      page,
      'notes/Redes.md',
      '---\ntype: reading\ntitle: "Redes de computadores"\nstatus: lido\n---\nAnotação.\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    await pressShortcut(page, 'Mod+K')
    await page.keyboard.type('redes de comp')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    // Listed once, as a reading (not again as a note).
    await expect(palette.getByRole('option', { name: /^Redes de computadores/u })).toHaveCount(1)
    await expect(
      palette.getByRole('option', { name: /^Redes de computadores, Leitura$/u }),
    ).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Leituras' })).toBeVisible()
    await expect(page).toHaveURL(/#\/leituras\/notes\/Redes\.md$/u)
    const title = page.getByRole('link', { name: 'Redes de computadores' })
    await expect(title).toBeFocused()
    await expect(title).toBeInViewport()

    // ---- Novo › Leitura opens the form ---------------------------------------------------------
    await page.getByRole('navigation').getByRole('link', { name: 'Início' }).click()
    await page.getByRole('button', { name: 'Novo', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Leitura', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Nova leitura' })
    await expect(dialog).toBeVisible()
    // The menu let the keyboard go: the form has it.
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true)
  })
})
