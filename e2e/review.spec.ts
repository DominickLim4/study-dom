import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Revisão in the built app: two cards written through the / menu, a session by keyboard (one card
// "bom", one "de novo" that comes back), the summary, the counts on Revisão and on Home, the same
// queue after a reload (it comes from the log), and a problem solved long ago (placed there by a
// prepared log file) that is due, redone in its workspace, and leaves the session. No request
// leaves the app's address.

const greeting = /^Bo(m dia|a tarde|a noite)\./

/** Every request that leaves the app's own address. */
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
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

function editor(page: Page): Locator {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

async function goToReview(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Revisão' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
}

/** The number under one of the counts of the Revisão screen. */
function count(page: Page, label: string): Locator {
  return page.locator('.rev-counts > div').filter({ hasText: label }).locator('dd')
}

/**
 * Places the cursor at the end of the paragraph holding `text`. The click goes through the locator,
 * which places it when it lands and checks the paragraph is still under the pointer: what is above
 * can move just before (a card block shows its drawing for a frame or two while it is typed in).
 */
async function caretAfter(page: Page, text: string): Promise<void> {
  const paragraph = editor(page).locator('p', { hasText: text }).last()
  const box = await paragraph.boundingBox()
  if (box === null) throw new Error(`no paragraph with ${text}`)
  await paragraph.click({ position: { x: box.width - 1, y: box.height - 4 } })
}

/** "/Cartão" on a new line after `after`, then the front and the back typed over the placeholders. */
async function writeCard(page: Page, after: string, front: string, back: string): Promise<void> {
  await caretAfter(page, after)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/Cartão')
  await expect(page.getByRole('option', { name: /Cartão/ }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  // The front's placeholder is selected: typing replaces it.
  await page.keyboard.type(front)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+ArrowLeft')
  for (let left = 'Resposta'.length - 1; left > 0; left--) {
    await page.keyboard.press('Shift+ArrowLeft')
  }
  await page.keyboard.type(back)
}

function session(page: Page): Locator {
  return page.getByRole('region', { name: 'Sessão de revisão' })
}

test.describe('review', () => {
  test('cards written with the / menu, reviewed by keyboard, counted on Revisão and on Home', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)

    await page.getByRole('link', { name: 'Notas' }).click()
    await page.getByRole('button', { name: 'Nova nota' }).click()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.type('Abertura')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Fechamento')
    await writeCard(page, 'Abertura', 'Quanto é dois mais dois', 'Quatro')
    await writeCard(page, 'Fechamento', 'Capital do Brasil', 'Brasília')
    await expect(page.locator('.note-status')).toContainText('Salvo')

    await goToReview(page)
    await expect(count(page, 'Novos')).toHaveText('2')
    await expect(count(page, 'Feitos hoje')).toHaveText('0')
    await page.getByRole('button', { name: 'Começar revisão' }).click()

    const card = session(page).locator('.rev-front')
    await expect(card).toHaveText('Quanto é dois mais dois')
    await page.keyboard.press(' ')
    await expect(session(page).getByText('Quatro')).toBeVisible()
    await expect(session(page).getByRole('button', { name: /Bom volta em/ })).toBeVisible()
    await page.keyboard.press('3')

    await expect(card).toHaveText('Capital do Brasil')
    await page.keyboard.press(' ')
    await expect(session(page).getByText('Brasília')).toBeVisible()
    await page.keyboard.press('1')

    // "De novo": the card comes back once the log has the rating, before the one rated "bom".
    await expect(session(page).locator('.rev-progress')).toContainText('2 feitas')
    await expect(card).toHaveText('Capital do Brasil')
    await expect(session(page).getByText('Brasília')).toBeHidden()

    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    const summary = page.locator('.rev-summary-list')
    await expect(summary).toContainText('2 cartões')
    await expect(summary).toContainText('De novo 1 · Difícil 0 · Bom 1 · Fácil 0')
    // "Bom" moved the first card days ahead; the one rated "de novo" is still due today.
    await expect(summary).toContainText('Restam hoje1 item')

    await page.getByRole('button', { name: 'Voltar' }).click()
    await expect(count(page, 'Feitos hoje')).toHaveText('2')
    await expect(count(page, 'Vencidos')).toHaveText('1')
    await expect(count(page, 'Novos')).toHaveText('0')

    await page.getByRole('navigation').getByRole('link', { name: 'Início' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('1 revisão para hoje.')
    await expect(page.getByRole('link', { name: 'Começar revisão' })).toBeVisible()

    // The schedule comes from the log: after a reload the queue is the same.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('1 revisão para hoje.')
    await goToReview(page)
    await expect(count(page, 'Feitos hoje')).toHaveText('2')
    await expect(count(page, 'Vencidos')).toHaveText('1')

    expect(outside).toEqual([])
  })

  test('new cards a day come from Configurações, are kept in the vault, and cards show formatting', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    const card = (id: string, front: string) =>
      `\`\`\`card\nid: ${id}\nfront: "${front}"\nback: Verso\n\`\`\`\n\n`
    await writeVaultFile(
      page,
      'notes/Heaps.md',
      `# Heaps\n\n${card('c-1', 'O que é um **heap** e o `heapq`? Veja [[Heaps]].')}${card('c-2', 'Dois')}${card('c-3', 'Três')}`,
    )
    await page.reload()
    await goToReview(page)
    await expect(count(page, 'Novos')).toHaveText('3')

    await page.evaluate(() => {
      location.hash = '#/configuracoes/revisao'
    })
    await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
    const field = page.getByRole('spinbutton', { name: 'Cartões novos por dia' })
    await expect(field).toHaveValue('20')
    await field.fill('500')
    await expect(page.getByText('Use um número inteiro de 0 a 200.')).toBeVisible()
    await field.fill('1')
    await field.press('Enter')
    await expect
      .poll(async () => {
        const files = await vaultFiles(page)
        const entry = Object.entries(files).find(([name]) => name.endsWith('settings.json'))?.[1]
        return entry === undefined
          ? null
          : (JSON.parse(entry.slice(entry.indexOf(' ') + 1)) as unknown)
      })
      .toEqual({ review: { newPerDay: 1, desiredRetention: 0.9 } })

    await page.reload()
    await expect(field).toHaveValue('1')
    await goToReview(page)
    await expect(count(page, 'Novos')).toHaveText('1')
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    const front = session(page).locator('.rev-front')
    await expect(front.locator('strong')).toHaveText('heap')
    await expect(front.locator('code')).toHaveText('heapq')
    await expect(front.getByRole('button', { name: 'Heaps' })).toBeVisible()
  })

  test('a problem solved long ago is due, redone in its workspace, and leaves the session', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)

    // A problem with one case, and a log saying it was solved forty days ago.
    const solvedAt = new Date(Date.now() - 40 * 86_400_000).toISOString()
    await writeVaultFile(
      page,
      'problems/Ilhas/problem.md',
      '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar as ilhas.\n',
    )
    await writeVaultFile(
      page,
      'problems/Ilhas/tests.json',
      JSON.stringify({
        v: 1,
        entry: 'ilhas',
        cases: [{ id: 'c1', args: [[1, 0, 1]], expected: 2 }],
      }),
    )
    const event = {
      v: 1,
      id: '01JC0000000000000000000000',
      at: solvedAt,
      device: 'web-aaaaaaaaaaaa',
      type: 'attempt',
      problem: 'p-ilhas',
      solution: 'solucao.js',
      lang: 'js',
      passed: 1,
      total: 1,
      durationMs: 600_000,
    }
    await writeVaultFile(
      page,
      `.studydom/log/web-aaaaaaaaaaaa/${solvedAt.slice(0, 7)}.jsonl`,
      `${JSON.stringify(event)}\n`,
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await goToReview(page)
    await expect(count(page, 'Vencidos')).toHaveText('1')
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    await expect(session(page).getByText('Problema para refazer')).toBeVisible()
    await expect(session(page).locator('.rev-front')).toHaveText('Ilhas')
    await page.keyboard.press('Enter')

    // Redo it in the workspace beside, and conclude the attempt: that is its review.
    const workspace = page.locator('.prob-ws').filter({
      has: page.getByRole('heading', { name: 'Ilhas' }),
    })
    await expect(workspace).toBeVisible()
    await workspace.getByRole('button', { name: 'JavaScript' }).click()
    const code = workspace.locator('.cm-content')
    await code.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText(
      'function ilhas(xs) {\n  return xs.filter((x) => x === 1).length\n}',
    )
    await workspace.getByRole('button', { name: 'Executar', exact: true }).click()
    await expect(workspace.locator('.prob-run-headline')).toContainText('O caso passou.')
    await workspace.getByRole('button', { name: 'Concluir tentativa' }).click()
    const dialog = page.getByRole('dialog', { name: 'Concluir tentativa' })
    await dialog.getByRole('radio', { name: 'Ok' }).click()
    await dialog.getByRole('button', { name: 'Registrar tentativa' }).click()
    await expect(dialog).toBeHidden()

    // Back in the session: the problem left the queue, and the session is over.
    await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible()
    await expect(page.locator('.rev-summary-list')).toContainText('Problemas refeitos')

    expect(outside).toEqual([])
  })
})
