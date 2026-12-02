import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile } from './app/fixtures'

// Tarefas in the built app, on real browser storage: tasks written in notes, the views, ticking
// from a list (only that line changes), quick capture into the daily note, and the Home.

const greeting = /^Bo(m dia|a tarde|a noite)\./

function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const today = localDate(new Date())
const tomorrow = localDate(new Date(Date.now() + 24 * 3_600_000 + 60_000))
const daysAgo = (days: number) => localDate(new Date(Date.now() - days * 24 * 3_600_000))

async function createVault(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Criar vault' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

/** Writes notes behind the app's back, then reloads so the app reads them. */
async function seed(page: Page, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** The text of a vault file, read from the browser's storage. */
async function fileText(page: Page, path: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const files = Object.entries(await vaultFiles(page))
      // WebKit on macOS reports stored names in NFD; vault paths are NFC.
      const entry = files.find(([name]) => name.normalize('NFC') === path)?.[1]
      return entry?.slice(entry.indexOf(' ') + 1)
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('NotFoundError')) throw error
      await page.waitForTimeout(100)
    }
  }
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    location.hash = target
  }, hash)
}

async function openView(page: Page, view: 'hoje' | 'proximas' | 'por-nota'): Promise<void> {
  await go(page, `#/tasks/${view}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible()
}

function task(page: Page, text: string) {
  return page.getByRole('checkbox', { name: text, exact: true })
}

function status(page: Page) {
  return page.locator('.app-announcement-line')
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

test.describe('Tarefas', () => {
  test('a task typed in a note shows in Hoje', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)
    await seed(page, { 'notes/Heaps.md': 'Revisão.\n' })

    await go(page, '#/notes/notes/Heaps.md')
    await expect(editor(page)).toBeVisible()
    const paragraph = editor(page).locator('p', { hasText: 'Revisão.' })
    const box = await paragraph.boundingBox()
    if (box === null) throw new Error('no paragraph')
    await page.mouse.click(box.x + box.width - 1, box.y + box.height - 4)
    await page.keyboard.press('Enter')
    await page.keyboard.type(`[ ] refazer o heapify @due(${today})`)
    await expect
      .poll(() => fileText(page, 'notes/Heaps.md'))
      .toMatch(new RegExp(`- \\[ \\] refazer o heapify @due\\(${today}\\)\\n$`))

    await openView(page, 'hoje')
    await expect(task(page, 'refazer o heapify')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Vence hoje' })).toContainText('Heaps')
  })

  test('ticking in Hoje changes only that line and dates it today', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)
    const before = [
      '---',
      'id: 01JDTASKS',
      '---',
      '# Grafos',
      '',
      `- [ ] revisar BFS @due(${today}) @priority(high)`,
      `  - [ ] revisar BFS @due(${today}) @priority(high)`,
      `- [ ] estudar Dijkstra @due(${daysAgo(2)})`,
      '> - [ ] citação que não muda',
      '',
    ].join('\r\n')
    await seed(page, { 'notes/Grafos.md': before })

    await openView(page, 'hoje')
    const overdue = page.getByRole('region', { name: 'Atrasadas' })
    await expect(overdue.getByRole('checkbox', { name: 'estudar Dijkstra' })).toBeVisible()
    await expect(overdue).toContainText('Atrasada há 2 dias')

    // Keyboard: the first row is the overdue one; down to the nested twin, then Space.
    await overdue.getByRole('checkbox', { name: 'estudar Dijkstra' }).focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    await expect(status(page)).toContainText('Tarefa concluída.')

    const expected = before.replace(
      `  - [ ] revisar BFS @due(${today}) @priority(high)`,
      `  - [x] revisar BFS @due(${today}) @priority(high) @done(${today})`,
    )
    await expect.poll(() => fileText(page, 'notes/Grafos.md')).toBe(expected)
    // The ticked task leaves Hoje; focus lands on a row still there.
    await expect(page.getByRole('checkbox', { name: 'revisar BFS' })).toHaveCount(1)
    await expect(page.getByRole('checkbox', { name: 'revisar BFS' })).toBeFocused()
  })

  test('opening a task puts the caret on its line, scrolled into view', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)
    const filler = Array.from({ length: 80 }, (_, index) => `Parágrafo ${String(index)}.\n`)
    await seed(page, {
      'notes/Longa.md': [
        '- [ ] primeira tarefa sem data\n',
        '\n',
        ...filler.flatMap((line) => [line, '\n']),
        `- [ ] tarefa lá embaixo @due(${today})\n`,
      ].join(''),
    })

    await openView(page, 'hoje')
    await task(page, 'tarefa lá embaixo').focus()
    await page.keyboard.press('Enter')

    const item = editor(page).locator('li', { hasText: 'tarefa lá embaixo' })
    await expect(item).toBeInViewport()
    await expect(editor(page)).toBeFocused()
    // Typing lands at the end of that task.
    await page.keyboard.type(' agora')
    await expect
      .poll(() => fileText(page, 'notes/Longa.md'))
      .toContain(`- [ ] tarefa lá embaixo @due(${today}) agora\n`)
  })

  test('quick capture adds a line to the daily note', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)

    await openView(page, 'proximas')
    await page.getByRole('button', { name: 'Anotar tarefa' }).click()
    const field = page.getByRole('textbox', { name: 'Tarefa' })
    await expect(field).toBeFocused()
    await field.fill('ler sobre tries')
    await page.getByRole('radio', { name: 'Amanhã' }).click()
    await field.press('Enter')

    await expect(status(page)).toContainText('Tarefa anotada na nota de hoje.')
    await expect
      .poll(() => fileText(page, `daily/${today}.md`))
      .toMatch(new RegExp(`\\n- \\[ \\] ler sobre tries @due\\(${tomorrow}\\)\\n$`))
    await expect(task(page, 'ler sobre tries')).toBeVisible()

    await page.getByRole('button', { name: 'Abrir nota' }).click()
    await expect(page.getByRole('heading', { level: 1, name: today })).toBeVisible()
  })

  test('a new date from the row menu moves the task to Próximas', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)
    await seed(page, { 'notes/Plano.md': `- [ ] resolver DP @due(${today})\n- [ ] outra\n` })

    await openView(page, 'hoje')
    const row = task(page, 'resolver DP')
    await row.focus()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: /Amanhã/ })).toBeVisible()
    await menu.getByRole('menuitem', { name: /Amanhã/ }).click()

    await expect(task(page, 'resolver DP')).toHaveCount(0)
    await expect(page.getByText('Nada vence hoje.')).toBeVisible()
    await expect
      .poll(() => fileText(page, 'notes/Plano.md'))
      .toBe(`- [ ] resolver DP @due(${tomorrow})\n- [ ] outra\n`)

    await page.getByRole('radio', { name: 'Próximas' }).click()
    await expect(page.getByRole('region', { name: /^Amanhã/ })).toContainText('resolver DP')
    // The view is remembered on the device.
    await go(page, '#/')
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await page.getByRole('link', { name: 'Tarefas', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Próximas' })).toBeChecked()
  })

  test('the Home counts today’s tasks and ticks them in place', async ({ app }) => {
    const page = app.page
    await app.open()
    await createVault(page)
    await seed(page, {
      'notes/Heaps.md': `- [ ] provar O(n) @due(${daysAgo(1)})\n- [ ] heapify @due(${today})\n`,
    })

    await expect(
      page.getByRole('heading', { level: 1, name: /2 tarefas para hoje, 1 atrasada\.$/ }),
    ).toBeVisible()
    await page.getByRole('checkbox', { name: 'heapify' }).click()
    await expect
      .poll(() => fileText(page, 'notes/Heaps.md'))
      .toBe(`- [ ] provar O(n) @due(${daysAgo(1)})\n- [x] heapify @due(${today}) @done(${today})\n`)
    await expect(
      page.getByRole('heading', { level: 1, name: /1 tarefa para hoje, 1 atrasada\.$/ }),
    ).toBeVisible()
  })
})
