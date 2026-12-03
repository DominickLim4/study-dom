import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Trilhas and code blocks in the built app: a track created and filled in the editor with a note
// and a sample problem, the note marked as studied and the progress counted; JavaScript and
// Python blocks of a note run with their output under them, and the file's bytes do not change.
// No request leaves the app's address.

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

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

/** Types `[[name`, then takes the first suggestion. */
async function linkTo(page: Page, name: string): Promise<void> {
  await page.keyboard.type(`[[${name}`)
  await expect(page.getByRole('option').first()).toBeVisible()
  await page.keyboard.press('Enter')
}

test.describe('tracks', () => {
  test('a track with a note and a problem; the note marked as studied counts', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeVaultFile(page, 'notes/Grafos.md', '---\nid: n-grafos\n---\nVértices e arestas.\n')
    await writeVaultFile(
      page,
      'problems/Ilhas/problem.md',
      '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar ilhas.\n',
    )
    await writeVaultFile(
      page,
      'problems/Ilhas/tests.json',
      JSON.stringify({ v: 1, entry: 'ilhas', cases: [{ id: 'c1', args: [[1]], expected: 1 }] }),
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await page.getByRole('navigation').getByRole('link', { name: 'Trilhas' }).click()
    await expect(page.getByText(/Nenhuma trilha ainda/u)).toBeVisible()
    await page.getByRole('button', { name: 'Nova trilha' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Nova trilha' })
    await dialog.getByLabel('Nome da trilha').fill('Grafos do zero')
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    // No items yet: they are written in the editor below.
    await dialog.getByRole('button', { name: 'Continuar' }).click()
    await dialog.getByRole('button', { name: 'Criar trilha' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos do zero' })).toBeVisible()

    // The track is a note: its items are written in the editor.
    await page.getByRole('link', { name: 'Editar trilha' }).click()
    await expect(editor(page)).toBeVisible()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('- ')
    await linkTo(page, 'Grafos')
    await page.keyboard.press('Enter')
    await linkTo(page, 'Ilhas')
    await expect(page.locator('.note-status')).toContainText('Salvo')

    await page.getByRole('navigation').getByRole('link', { name: 'Trilhas' }).click()
    const row = page.locator('.trk-row').filter({ hasText: 'Grafos do zero' })
    await expect(row).toContainText('0 de 2 itens')
    await row.getByRole('link').click()
    const items = page.locator('.trk-item')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0)).toContainText('Nota')
    await expect(items.nth(1)).toContainText('Problema')

    await items.nth(0).getByRole('button', { name: 'Marcar como estudada' }).click()
    await expect(items.nth(0)).toContainText('Estudada')
    await expect(page.locator('.trk-track-head')).toContainText('1 de 2 itens')

    // The problem opens in its workspace.
    await items.nth(1).getByRole('link', { name: 'Ilhas' }).click()
    await expect(page.locator('.prob-ws').first()).toBeVisible()
    expect(outside).toEqual([])
  })

  test('code blocks of a note run, and the note is not written', async ({ app }) => {
    test.setTimeout(150_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await writeVaultFile(
      page,
      'notes/Código.md',
      "```js\nconsole.log([3, 1, 2].toSorted())\nconsole.error('cuidado')\n```\n\n```python\nprint('olá')\nsum(range(10))\n```\n",
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const before = (await vaultFiles(page))['notes/Código.md']
    await page.evaluate(() => {
      location.hash = '#/notes/notes/C%C3%B3digo.md'
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Código' })).toBeVisible()

    const blocks = page.locator('.note-code')
    await blocks.nth(0).getByRole('button', { name: 'Executar' }).click()
    await expect(blocks.nth(0).locator('[data-stream="stdout"]')).toHaveText('[1, 2, 3]\n')
    await expect(blocks.nth(0).locator('[data-stream="stderr"]')).toHaveText('cuidado\n')

    await blocks.nth(1).getByRole('button', { name: 'Executar' }).click()
    await expect(blocks.nth(1).locator('[data-stream="stdout"]')).toHaveText('olá\n', {
      timeout: 90_000,
    })
    await expect(blocks.nth(1).locator('[data-value]')).toHaveText('45')

    await blocks.nth(0).getByRole('button', { name: 'Limpar' }).click()
    await expect(blocks.nth(0).locator('.note-code-output')).toHaveCount(0)
    await expect(page.locator('.note-status')).toContainText('Salvo')
    expect((await vaultFiles(page))['notes/Código.md']).toBe(before)
    expect(outside).toEqual([])
  })
})
