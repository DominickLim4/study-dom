import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// Problems in the built app, on real browser storage: creating a problem, its cases, solutions in
// JavaScript and Python run in the isolated runner, an endless loop stopped by the time limit,
// concluding an attempt (the list shows it solved), a reload that keeps code and cases, and no
// request leaving the app's own address.

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function press(page: Page, shortcut: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(shortcut.replace('Mod', mod))
}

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

async function goToProblems(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: 'Problemas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Problemas' })).toBeVisible()
}

/** The workspace's pane: the one whose heading is the problem's title. */
function workspace(page: Page, title: string): Locator {
  return page.locator('.prob-ws').filter({ has: page.getByRole('heading', { name: title }) })
}

/** Through the guide: no statement, no cases, a first solution in `lang`. */
async function createProblem(
  page: Page,
  title: string,
  entry: string,
  lang: 'JavaScript' | 'Python' = 'JavaScript',
): Promise<Locator> {
  await page.getByRole('button', { name: 'Novo problema' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Novo problema' })
  await dialog.getByRole('textbox', { name: 'Título' }).fill(title)
  await dialog.getByRole('radio', { name: 'Fácil' }).check()
  await dialog.getByRole('textbox', { name: /Tópicos/ }).fill('arrays, hash')
  await dialog.getByRole('textbox', { name: /Fonte/ }).fill('https://example.com/problems/two-sum')
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('radio', { name: lang }).check()
  await dialog.getByRole('textbox', { name: 'Nome da função' }).fill(entry)
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('button', { name: 'Continuar' }).click()
  await dialog.getByRole('button', { name: 'Criar problema' }).click()
  await expect(dialog).toBeHidden()
  const pane = workspace(page, title)
  await expect(pane).toBeVisible()
  return pane
}

async function addCase(pane: Locator, args: string, expected: string): Promise<void> {
  await pane.getByRole('button', { name: 'Adicionar caso' }).click()
  const form = pane.locator('.prob-case-form')
  await form.getByLabel('Argumentos (lista JSON)').fill(args)
  await form.getByLabel('Esperado (JSON)').fill(expected)
  await form.getByRole('button', { name: 'Salvar caso' }).click()
  await expect(form).toBeHidden()
}

/** Replaces the editor's text, as a paste would (no auto-closed brackets or re-indenting). */
async function writeCode(page: Page, pane: Locator, code: string): Promise<void> {
  const editor = pane.locator('.cm-content')
  await editor.click()
  // The editor's own select-all follows the platform (Meta on macOS), whatever the app announces.
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText(code)
  // The editor holds exactly this text (nothing left over, nothing re-indented).
  await expect(pane.locator('.cm-line')).toHaveText(code.split('\n'))
}

function runButton(pane: Locator): Locator {
  return pane.getByRole('button', { name: 'Executar', exact: true })
}

function summary(pane: Locator): Locator {
  return pane.locator('.prob-run-headline')
}

const BUGGY_JS = `function twoSum(nums, target) {
  for (let i = 0; i < nums.length; i++) {
    for (let j = i; j < nums.length; j++) {
      if (nums[i] + nums[j] === target) return [i, j]
    }
  }
  return null
}`

test.describe('problems', () => {
  test('solves a problem in JavaScript, concludes the attempt and keeps it all after a reload', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goToProblems(page)
    await expect(page.getByText(/Nenhum problema ainda/)).toBeVisible()

    const pane = await createProblem(page, 'Soma de dois', 'twoSum')
    // The statement opens as a note in the pane beside the workspace.
    await expect(page.locator('.app-pane')).toHaveCount(2)
    await expect(page.getByRole('heading', { level: 2, name: 'Enunciado' })).toBeVisible()

    await addCase(pane, '[[2, 7, 11, 15], 9]', '[0, 1]')
    await addCase(pane, '[[3, 3], 6]', '[0, 1]')
    await expect(pane.locator('.prob-case')).toHaveCount(2)

    await writeCode(page, pane, BUGGY_JS)
    await runButton(pane).click()
    await expect(summary(pane)).toContainText('1 de 2 casos passaram')
    const results = pane.locator('.prob-result')
    await expect(results.nth(0)).toContainText('passou')
    await expect(results.nth(1)).toContainText('falhou')
    await expect(results.nth(1)).toContainText('[0,0]')

    // Fixed, and run from the editor with the keyboard.
    await writeCode(page, pane, BUGGY_JS.replace('let j = i;', 'let j = i + 1;'))
    await press(page, 'Mod+Enter')
    await expect(summary(pane)).toContainText('Todos os 2 casos passaram.')

    await pane.getByRole('button', { name: 'Concluir tentativa' }).click()
    const dialog = page.getByRole('dialog', { name: 'Concluir tentativa' })
    await expect(dialog).toContainText('2 de 2 casos passaram')
    await dialog.getByRole('radio', { name: 'Ok' }).click()
    await dialog.getByRole('button', { name: 'Registrar tentativa' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('Tentativa registrada.')).toBeVisible()

    const files = await vaultFiles(page)
    const log = Object.entries(files).find(([path]) => path.startsWith('.studydom/log/'))
    expect(log?.[1]).toMatch(/"type":"attempt".*"passed":2,"total":2.*"rating":"ok"/u)

    await goToProblems(page)
    const row = page.locator('.prob-row').filter({ hasText: 'Soma de dois' })
    await expect(row).toContainText('Resolvido')

    // Reload: the code and the cases are where they were.
    await page.reload()
    await goToProblems(page)
    await page.locator('.prob-row').filter({ hasText: 'Soma de dois' }).getByRole('link').click()
    const again = workspace(page, 'Soma de dois')
    await expect(again.locator('.cm-content')).toContainText('let j = i + 1;')
    await expect(again.locator('.prob-case')).toHaveCount(2)

    expect(outside).toEqual([])
  })

  test('runs a Python solution, loading Python on first use', async ({ app }) => {
    test.setTimeout(150_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goToProblems(page)
    const pane = await createProblem(page, 'Soma em Python', 'two_sum', 'Python')
    await addCase(pane, '[[2, 7, 11, 15], 9]', '[0, 1]')
    await addCase(pane, '[[3, 2, 4], 6]', '[1, 2]')
    await writeCode(
      page,
      pane,
      [
        'def two_sum(nums, target):',
        '    seen = {}',
        '    for i, n in enumerate(nums):',
        '        if target - n in seen:',
        '            return [seen[target - n], i]',
        '        seen[n] = i',
        '',
      ].join('\n'),
    )
    await runButton(pane).click()
    await expect(summary(pane)).toContainText('Todos os 2 casos passaram.', { timeout: 120_000 })
    expect(outside).toEqual([])
  })

  test('stops an endless loop at the time limit and stays usable', async ({ app }) => {
    test.setTimeout(90_000)
    const outside = outsideRequests(app)
    const { page } = app
    await createVault(app)
    await goToProblems(page)
    const pane = await createProblem(page, 'Laço', 'spin')
    await addCase(pane, '[1]', '1')
    await writeCode(page, pane, 'function spin(n) {\n  while (true) {}\n}')
    await runButton(pane).click()
    await expect(pane.getByRole('button', { name: 'Parar' })).toBeVisible()
    await expect(summary(pane)).toContainText('Tempo esgotado', { timeout: 30_000 })

    // The page answers, and the next run works.
    await writeCode(page, pane, 'function spin(n) {\n  return n\n}')
    await runButton(pane).click()
    await expect(summary(pane)).toContainText('O caso passou.')
    expect(outside).toEqual([])
  })

  test('shows what is wrong with an invalid tests.json and writes nothing over it', async ({
    app,
  }) => {
    const { page } = app
    await createVault(app)
    await goToProblems(page)
    await createProblem(page, 'Casos quebrados', 'solve')
    // Edited by another program; the app reads it when the problem opens again.
    const broken = '{ "v": 1, "entry": "solve", "cases": [ { "id": 1 } ] }\n'
    await writeVaultFile(page, 'problems/Casos quebrados/tests.json', broken)
    await page.reload()
    const pane = workspace(page, 'Casos quebrados')
    await expect(pane.getByText('O tests.json não pode ser usado')).toBeVisible()
    await expect(pane.getByText(/O campo cases\.0\./u).first()).toBeVisible()
    await expect(pane.getByRole('button', { name: 'Adicionar caso' })).toHaveCount(0)
    await expect(runButton(pane)).toBeDisabled()
    const files = await vaultFiles(page)
    const tests = Object.entries(files).find(([path]) =>
      path.endsWith('Casos quebrados/tests.json'),
    )
    expect(tests?.[1].slice(tests[1].indexOf(' ') + 1)).toBe(broken)
  })

  // Opened from the list in the only pane, a problem's statement follows into a pane beside once
  // the notes' code is here: the workspace becomes half as wide and stacks its areas. A language
  // pressed just then is still a language chosen (a click whose pressed element leaves the page is
  // dropped by the browser): the panes keep their places until the press ends.
  test('a language pressed while the statement opens beside is chosen', async ({ app }) => {
    test.setTimeout(90_000)
    const { page, server } = app
    const notes = readdirSync(join('dist', 'assets')).find((name) => /^notes-.+\.js$/u.test(name))
    if (notes === undefined) throw new Error('no notes chunk in dist/assets')
    await createVault(app)
    await writeVaultFile(
      page,
      'problems/Ilhas/problem.md',
      '---\ntype: problem\nid: p-ilhas\ncreated: 2026-10-01T10:00:00.000Z\ntitle: Ilhas\n---\n## Enunciado\n\nContar as ilhas.\n',
    )
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await goToProblems(page)
    const statement = server.hold(`${new URL(server.url).pathname}assets/${notes}`)
    await page.getByRole('link', { name: /Ilhas/ }).first().click()

    const pane = workspace(page, 'Ilhas')
    const javascript = pane.getByRole('button', { name: 'JavaScript' })
    await expect(javascript).toBeVisible()
    await statement.arrived
    const box = await javascript.boundingBox()
    if (box === null) throw new Error('JavaScript has no box')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    statement.release()
    await expect(page.locator('.app-pane-switcher')).toHaveAttribute(
      'aria-label',
      'Painéis: 1 de 2',
    )
    await page.mouse.up()
    await expect(pane.locator('.cm-content')).toBeVisible()
    await expect(page.locator('section.app-pane')).toHaveCount(2)
    await expect(pane).toHaveAttribute('data-mode', 'stacked')
    await expect
      .poll(async () => Object.keys(await vaultFiles(page)))
      .toContain('problems/Ilhas/solutions/solucao.js')
  })
})
