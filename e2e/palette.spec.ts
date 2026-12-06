import type { Page } from '@playwright/test'
import { expect, removeVaultFile, test, writeVaultFile } from './app/fixtures'

// The palette finds everything in the built app: besides notes, problems, courses and their
// lessons, packs of cards and roadmaps, each row with its kind, each opening on its own screen;
// with nothing typed it lists what was opened last on this device, and what left the vault
// leaves that list. The vault holds a few hundred problems, so the search runs on a real size.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function modKey(page: Page): Promise<'Meta' | 'Control'> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  return announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
}

const files: Record<string, string> = {
  'notes/Grafos.md': 'Vértices e arestas.\n',
  'problems/two-sum/problem.md':
    '---\ntype: problem\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K7\ntitle: Soma de dois\ndifficulty: easy\n---\nAche dois números.\n',
  'courses/grafos/course.md': [
    '---',
    'type: course',
    'id: c-grafos',
    'title: "Grafos do zero"',
    '---',
    '## Percursos',
    '- [[01-largura|Busca em largura]]',
    '',
  ].join('\n'),
  'courses/grafos/01-largura.md':
    '---\ntype: lesson\nid: l-01\ncourse: c-grafos\ntitle: "Busca em largura"\n---\nUma fila guarda a fronteira.\n',
  'flashcards/Programação/Python básico/deck.md':
    '---\ntype: deck\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K8\ntitle: Python básico\n---\n',
  'tracks/backend.md': '---\ntype: track\nid: t-backend\ntitle: Backend\n---\n## Base\n',
}

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  // A few hundred more, so the palette searches a vault of some size.
  for (let n = 0; n < 300; n++) {
    await writeVaultFile(
      page,
      `problems/extra-${String(n)}/problem.md`,
      `---\ntype: problem\ntitle: Exercício ${String(n)}\n---\nTexto.\n`,
    )
  }
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

const palette = (page: Page) => page.getByRole('dialog', { name: 'Paleta de comandos' })

/**
 * After a reload the index reads the vault before the palette can find anything but notes by
 * name: its catalog answers once every note is read, the 300 new problems the first time. That
 * read is the index's and storage's work, not the palette's, and on a slow runner (WebKit on the
 * CI) it takes well over the usual 5 s; the palette lists the rows as soon as it is done.
 */
const INDEX_READ_MS = 60_000

/** Opens the palette, types `text` and waits for `name` to be the chosen row. */
async function find(page: Page, text: string, name: RegExp, timeout?: number): Promise<number> {
  await page.keyboard.press(`${await modKey(page)}+k`)
  await expect(palette(page)).toBeVisible()
  const started = Date.now()
  await page.keyboard.type(text)
  await expect(palette(page).getByRole('option', { name }).first()).toHaveAttribute(
    'aria-selected',
    'true',
    timeout === undefined ? {} : { timeout },
  )
  return Date.now() - started
}

test.describe('the palette finds everything', () => {
  test('problems, lessons, packs and roadmaps by name, then what was opened last', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await app.open()
    await createVault(page)

    // The first search waits for the index's first read (see INDEX_READ_MS) and is not one of
    // the measures: those time the palette on a vault the index already knows.
    const firstRead = await find(page, 'soma', /^Soma de dois, Problema$/, INDEX_READ_MS)
    await page.keyboard.press('Escape')
    await expect(palette(page)).toBeHidden()

    const took: number[] = []
    took.push(await find(page, 'soma', /^Soma de dois, Problema$/))
    await page.keyboard.press('Enter')
    // The statement opens by itself in the pane beside, a moment later, under the same title:
    // the problem's own heading is the workspace's.
    await expect(
      page.locator('.prob-ws').getByRole('heading', { level: 1, name: 'Soma de dois' }),
    ).toBeVisible()
    await expect(page).toHaveURL(/#\/problems\/two-sum$/)

    took.push(await find(page, 'largura', /^Busca em largura, Aula, Grafos do zero › Percursos$/))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Busca em largura' })).toBeVisible()
    await expect(page).toHaveURL(/#\/courses\/grafos\/01-largura$/)

    took.push(await find(page, 'python', /^Python básico, Flashcards, Programação$/))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Python básico' })).toBeVisible()

    took.push(await find(page, 'backend', /^Backend, Roadmap$/))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Backend' })).toBeVisible()

    // A note and a course in the same list, each with its kind.
    took.push(await find(page, 'grafos', /^Grafos, Nota/))
    await expect(
      palette(page).getByRole('option', { name: /^Grafos do zero, Curso$/ }),
    ).toBeVisible()
    await page.keyboard.press('Escape')
    console.log('palette: ms from typing to the chosen row, 300+ problems', took, {
      firstReadAfterReload: firstRead,
    })

    // ---- nothing typed: what was opened last, newest first ----------------------------------
    await page.keyboard.press(`${await modKey(page)}+k`)
    const recent = palette(page).getByRole('group', { name: 'Abertos por último' })
    await expect(recent.getByRole('option')).toHaveText([
      /^Backend/,
      /^Python básico/,
      /^Busca em largura/,
      /^Soma de dois/,
    ])
    await page.keyboard.press('Escape')

    // ---- a problem that left the vault leaves the list ---------------------------------------
    await removeVaultFile(page, 'problems/two-sum/problem.md')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Backend' })).toBeVisible()
    await page.keyboard.press(`${await modKey(page)}+k`)
    // The list is checked against the catalog, so again once the index has read the vault.
    await expect(recent.getByRole('option')).toHaveText(
      [/^Backend/, /^Python básico/, /^Busca em largura/],
      { timeout: INDEX_READ_MS },
    )
  })
})
