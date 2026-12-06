import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Studying with problems in the built app: a failed attempt turns into a lesson card in the
// problem's statement (open beside it in the editor), which the review then asks; and the weak
// points by pattern on the Problems screen, from the log, with the filter and "Praticar".

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

async function goTo(page: Page, area: 'Problemas' | 'Revisão'): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: area }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: area })).toBeVisible()
}

function workspace(page: Page, title: string): Locator {
  return page.locator('.prob-ws').filter({ has: page.getByRole('heading', { name: title }) })
}

const PROBLEM = 'problems/Soma de dois/problem.md'
const STATEMENT =
  '---\ntype: problem\nid: p-soma\ncreated: 2026-12-01T10:00:00.000Z\ntitle: Soma de dois\npatterns: [Hash map]\n---\n## Enunciado\n\nAche os dois índices.\n'

test.describe('studying with problems', () => {
  test('a failed attempt becomes a lesson card in the statement, and the review asks it', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    const { page } = app
    await createVault(app)
    await writeVaultFile(page, PROBLEM, STATEMENT)
    await writeVaultFile(
      page,
      'problems/Soma de dois/tests.json',
      JSON.stringify({
        v: 1,
        entry: 'twoSum',
        cases: [
          { id: 'c1', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
          { id: 'c2', args: [[3, 3], 6], expected: [0, 1] },
        ],
      }),
    )
    await page.reload()
    await goTo(page, 'Problemas')
    await page.locator('.prob-row').filter({ hasText: 'Soma de dois' }).getByRole('link').click()
    const pane = workspace(page, 'Soma de dois')
    await expect(pane).toBeVisible()
    // The statement is open beside it, in the note editor.
    await expect(page.getByRole('heading', { level: 2, name: 'Enunciado' })).toBeVisible()

    await pane.getByRole('button', { name: 'JavaScript' }).click()
    const editor = pane.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText(
      'function twoSum(nums, target) {\n  for (let i = 0; i < nums.length; i++)\n    for (let j = i; j < nums.length; j++)\n      if (nums[i] + nums[j] === target) return [i, j]\n}',
    )
    await pane.getByRole('button', { name: 'Executar', exact: true }).click()
    await expect(pane.locator('.prob-run-headline')).toContainText('1 de 2 casos passaram')

    await pane.getByRole('button', { name: 'Concluir tentativa' }).click()
    await page
      .getByRole('dialog', { name: 'Concluir tentativa' })
      .getByRole('button', { name: 'Registrar tentativa' })
      .click()

    // The attempt failed: the lesson form follows, on the lesson, with a question written.
    const lesson = page.getByRole('dialog', { name: 'O que você errou?' })
    await expect(lesson).toBeVisible()
    await expect(lesson.getByRole('textbox', { name: 'Pergunta do cartão' })).toHaveValue(
      'O que não posso esquecer em “Soma de dois”?',
    )
    const back = lesson.getByRole('textbox', { name: 'A lição' })
    await expect(back).toBeFocused()
    await back.fill('O segundo índice começa depois do primeiro: j = i + 1.')
    await lesson.getByRole('button', { name: 'Guardar lição' }).click()
    await expect(lesson).toBeHidden()
    await expect(page.getByRole('status').filter({ hasText: 'Lição guardada' })).toHaveText(
      /Lição guardada: já está na revisão\./u,
    )

    // Only added: the file starts as it was, then the heading and the card.
    const files = await vaultFiles(page)
    const written = files[PROBLEM] ?? ''
    const text = written.slice(written.indexOf(' ') + 1)
    expect(text.startsWith(STATEMENT)).toBe(true)
    expect(text.slice(STATEMENT.length)).toMatch(
      /^\n## Lições\n\n```card\nid: c-[0-9A-Z]{26}\nfront: "O que não posso esquecer em “Soma de dois”\?"\nback: "O segundo índice começa depois do primeiro: j = i \+ 1\."\n```\n$/u,
    )
    // The editor beside takes the new text up quietly: no conflict.
    await expect(page.getByRole('heading', { level: 2, name: 'Lições' })).toBeVisible()
    await expect(page.getByText(/conflito/iu)).toHaveCount(0)

    // Solved: no lesson form unless asked for, with a box in the dialog.
    await editor.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText(
      'function twoSum(nums, target) {\n  for (let i = 0; i < nums.length; i++)\n    for (let j = i + 1; j < nums.length; j++)\n      if (nums[i] + nums[j] === target) return [i, j]\n}',
    )
    await pane.getByRole('button', { name: 'Executar', exact: true }).click()
    await expect(pane.locator('.prob-run-headline')).toContainText('Todos os 2 casos passaram.')
    await pane.getByRole('button', { name: 'Concluir tentativa' }).click()
    const conclude = page.getByRole('dialog', { name: 'Concluir tentativa' })
    const ask = conclude.getByRole('checkbox', { name: 'Anotar uma lição em seguida' })
    await expect(ask).not.toBeChecked()
    await ask.check()
    await conclude.getByRole('button', { name: 'Registrar tentativa' }).click()
    await expect(lesson).toBeVisible()
    await lesson.getByRole('button', { name: 'Agora não' }).click()
    await expect(lesson).toBeHidden()

    await goTo(page, 'Revisão')
    await expect(
      page.locator('.rev-counts > div').filter({ hasText: 'Novos' }).locator('dd'),
    ).toHaveText('1')
    await page.getByRole('button', { name: 'Começar revisão' }).click()
    const session = page.getByRole('region', { name: 'Sessão de revisão' })
    await expect(session.locator('.rev-front')).toHaveText(
      'O que não posso esquecer em “Soma de dois”?',
    )
    await page.keyboard.press(' ')
    await expect(session.getByText('O segundo índice começa depois do primeiro')).toBeVisible()
  })

  test('weak points by pattern: honest with little data, then ranked, filtering and picking', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const { page } = app
    await createVault(app)
    const problems: [string, string][] = [
      ['Soma', 'Hash map'],
      ['Pares', 'Hash map'],
      ['Janela', 'Janela deslizante'],
      ['Ponteiros', 'Dois ponteiros'],
    ]
    for (const [title, pattern] of problems) {
      await writeVaultFile(
        page,
        `problems/${title}/problem.md`,
        `---\ntype: problem\nid: p-${title.toLowerCase()}\ntitle: ${title}\npatterns: [${pattern}]\n---\n## Enunciado\n`,
      )
    }
    await page.reload()
    await goTo(page, 'Problemas')
    const panel = page.getByRole('region', { name: 'Pontos fracos' })
    await expect(panel).toContainText(
      'Ainda é pouco para comparar: tente 3 problemas com padrão. Até agora, 0.',
    )

    // Attempts from the log: Pares failed; the others solved at the first try, Janela long ago.
    const day = 86_400_000
    const attempts: [string, number, number][] = [
      ['soma', 1, 3],
      ['pares', 0, 3],
      ['janela', 1, 10],
      ['ponteiros', 1, 2],
    ]
    const lines = attempts.map(([id, passed, daysAgo], index) =>
      JSON.stringify({
        v: 1,
        id: `01JC${String(index + 1).padStart(22, '0')}`,
        at: new Date(Date.now() - daysAgo * day).toISOString(),
        device: 'web-aaaaaaaaaaaa',
        type: 'attempt',
        problem: `p-${id}`,
        solution: 'solucao.js',
        lang: 'js',
        passed,
        total: 1,
        durationMs: 600_000,
      }),
    )
    const month = new Date().toISOString().slice(0, 7)
    await writeVaultFile(
      page,
      `.studydom/log/web-aaaaaaaaaaaa/${month}.jsonl`,
      `${lines.join('\n')}\n`,
    )
    await page.reload()
    await goTo(page, 'Problemas')

    const names = panel.locator('.prob-weak-name')
    await expect(names).toHaveText(['Hash map', 'Janela deslizante', 'Dois ponteiros'])
    await expect(panel.getByRole('meter', { name: 'Resolvidos em Hash map' })).toHaveAttribute(
      'aria-valuetext',
      '1 de 2 resolvidos',
    )
    await expect(panel).toContainText('1 de 2 de primeira · mediana 10 min · praticado há 3 dias')

    // A pattern's name sets the list's filter, and again clears it.
    await panel.getByRole('button', { name: 'Janela deslizante' }).click()
    await expect(page.locator('.prob-list-count')).toHaveText('1 de 4 problemas')
    await expect(page.getByRole('combobox', { name: 'Padrão' })).toHaveValue('Janela deslizante')
    await panel.getByRole('button', { name: 'Janela deslizante' }).click()
    await expect(page.locator('.prob-list-count')).toHaveText('4 problemas')

    // "Praticar" opens the problem tried and not solved of the weakest pattern.
    await expect(panel).toContainText(
      'Para praticar: Pares de Hash map · tentado e ainda não resolvido',
    )
    await panel.getByRole('button', { name: 'Praticar' }).click()
    await expect(workspace(page, 'Pares')).toBeVisible()
  })
})
