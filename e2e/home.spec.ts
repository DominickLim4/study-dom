import type { Page } from '@playwright/test'
import { expect, test, writeVaultFile, type AppFixture } from './app/fixtures'

// Início in the built app: three bands (the greeting with the date, the retention line, and what
// to do now), the quick capture as one line until something is typed, and "Continuar" with the
// review waiting and the last note touched. The detailed progress table is in Perfil.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

test.describe('Início', () => {
  test('shows today’s work and where to continue, and no progress table', async ({ app }) => {
    const page = await createVault(app)
    // A card not seen yet is a review for today; the note last written is the one to continue.
    await writeVaultFile(
      page,
      'notes/Grafos.md',
      '---\nid: n-grafos\n---\nVértices e arestas.\n\n```card\nid: c-1\nfront: O que é um grafo?\nback: Vértices e arestas.\n```\n',
    )
    // WebKit's file storage keeps modification times to the second: two writes 50 ms apart can
    // share one, and the order of the recent notes is then a coin toss.
    await page.waitForTimeout(1100)
    await writeVaultFile(page, 'notes/Heaps.md', 'Uma árvore quase completa.\n')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    await expect(page.getByRole('region', { name: 'Para hoje' })).toBeVisible()
    const next = page.getByRole('region', { name: 'Continuar' })
    await expect(next).toContainText('1 revisão espera por você hoje.')
    const notes = next.getByRole('listitem')
    await expect(notes).toHaveCount(2)
    await expect(notes.first()).toContainText('Heaps')
    await expect(page.getByRole('region', { name: 'Progresso' })).toHaveCount(0)
    await expect(page.locator('.retention')).toBeVisible()

    // The review starts from here.
    await next.getByRole('link', { name: 'Começar revisão' }).click()
    await expect(page).toHaveURL(/#\/review/u)

    // And the note opens from here.
    await page.getByRole('navigation').getByRole('link', { name: 'Início' }).click()
    await next.getByRole('link', { name: /^Heaps/u }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Heaps' })).toBeVisible()
  })

  test('the quick capture is one line until something is typed, and writes a task for today', async ({
    app,
  }) => {
    const page = await createVault(app)
    const today = page.getByRole('region', { name: 'Para hoje' })
    const field = today.getByRole('textbox', { name: /tarefa/iu })
    await expect(today.getByRole('radiogroup')).toHaveCount(0)
    await field.fill('revisar BFS')
    // The date and the priority appear with the text, today already chosen.
    await expect(today.getByRole('radio', { name: 'Hoje' })).toBeChecked()
    await field.press('Enter')
    await expect(today.getByText('revisar BFS')).toBeVisible()
    await expect(field).toHaveValue('')
    await expect(today.getByRole('radiogroup')).toHaveCount(0)
  })
})
