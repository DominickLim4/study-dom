import type { Locator, Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// "Mover curso para a lixeira", in the built app: from the list with "Desfazer", from the
// presentation and the palette with the notes beside it and a lesson being written, and a restore
// from Notas › Lixeira that gives back the progress, the cards due and the marks (the event log is
// never touched). Panes on the course go back to Cursos; nothing typed is lost.

const greeting = /^Bo(m dia|a tarde|a noite)\./
const DEVICE = 'web-bbbbbbbbbbbb'

const lesson = (id: string, title: string, body: string) =>
  `---\ntype: lesson\nid: ${id}\ncourse: c-grafos\ntitle: "${title}"\n---\n${body}\n`
const card = (id: string, front: string) =>
  `\n\`\`\`card\nid: ${id}\nfront: ${front}\nback: Verso.\n\`\`\`\n`

const event = (fields: Record<string, unknown>) =>
  JSON.stringify({ v: 1, device: DEVICE, ...fields })

const files: Record<string, string> = {
  'courses/grafos/course.md':
    '---\ntype: course\nid: c-grafos\ntitle: "Grafos"\n---\nUm curso curto.\n\n- [[01-vertices|Vértices]]\n- [[02-arvores|Árvores]]\n',
  'courses/grafos/01-vertices.md': lesson(
    'l-01',
    'Vértices',
    `Um grafo tem vértices bipartidos.\n${card('c-g1', 'O que é um vértice?')}`,
  ),
  'courses/grafos/02-arvores.md': lesson(
    'l-02',
    'Árvores',
    `Uma árvore é conexa.\n${card('c-g2', 'O que é uma árvore?')}`,
  ),
  'courses/grafos/assets/figura.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>',
  'Rascunho.md': 'Uma nota minha.\n',
  [`.studydom/log/${DEVICE}/2026-12.jsonl`]: [
    event({
      id: '01JC0000000000000000000001',
      at: '2026-12-01T10:00:00.000Z',
      type: 'lesson-done',
      lesson: 'l-01',
      course: 'c-grafos',
    }),
    event({
      id: '01JC0000000000000000000002',
      at: '2026-12-01T10:01:00.000Z',
      type: 'review',
      item: 'c-g1',
      kind: 'card',
      rating: 1,
    }),
    event({
      id: '01JC0000000000000000000003',
      at: '2026-12-01T10:02:00.000Z',
      type: 'mark',
      lesson: 'l-01',
      course: 'c-grafos',
      anchor: { exact: 'bipartidos', prefix: 'vértices ', suffix: '.', start: 0 },
      color: 'green',
    }),
    '',
  ].join('\n'),
}

async function createVault(app: AppFixture): Promise<Page> {
  const { page } = app
  await app.open()
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  for (const [path, text] of Object.entries(files)) await writeVaultFile(page, path, text)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  return page
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((to) => {
    location.hash = to
  }, hash)
}

async function press(page: Page, keys: string): Promise<void> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  const mod = announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
  await page.keyboard.press(keys.replace('Mod', mod))
}

const row = (page: Page) => page.locator('.crs-card', { hasText: 'Grafos' })

/** The counts of the Revisão screen. */
async function reviewCounts(page: Page): Promise<{ due: string; fresh: string }> {
  await go(page, '#/review')
  await expect(page.getByRole('heading', { level: 1, name: 'Revisão' })).toBeVisible()
  const count = (label: string): Locator =>
    page.locator('.rev-counts > div').filter({ hasText: label }).locator('dd')
  await expect(count('Vencidos')).toBeVisible()
  return {
    due: (await count('Vencidos').textContent()) ?? '',
    fresh: (await count('Novos').textContent()) ?? '',
  }
}

/** Paths of the vault outside the app's own folder, under the course. */
async function courseFiles(page: Page): Promise<string[]> {
  return Object.keys(await vaultFiles(page))
    .filter((path) => path.startsWith('courses/'))
    .sort()
}

/** The confirmation, answered. */
async function confirm(page: Page): Promise<void> {
  const dialog = page.getByRole('alertdialog', { name: 'Mover “Grafos” para a lixeira?' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('com 2 aulas e 1 imagem da pasta')
  await expect(dialog).toContainText('Notas › Lixeira')
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Mover para a lixeira' }).click()
  await expect(dialog).toBeHidden()
}

test.describe('moving a course to the trash', () => {
  test('from the list: it leaves Cursos, Revisão and the palette; "Desfazer" brings it back', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    await app.page.setViewportSize({ width: 1440, height: 900 })
    const page = await createVault(app)
    await expect.poll(() => reviewCounts(page)).toEqual({ due: '1', fresh: '1' })
    await go(page, '#/courses')
    await expect(row(page)).toContainText('1 de 2 aulas')

    // The control is the last of the card's "⋯", in red; Cancelar leaves everything and gives the
    // keyboard back to the "⋯".
    const more = row(page).getByRole('button', { name: 'Mais ações de Grafos' })
    const trash = page.getByRole('menuitem', { name: 'Mover para a lixeira' })
    await more.click()
    await expect(page.getByRole('menuitem').last()).toHaveText('Mover para a lixeira')
    await trash.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
    await expect(more).toBeFocused()
    await more.click()
    await trash.click()
    await confirm(page)

    await expect(row(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeFocused()
    await expect(
      page.getByRole('status').filter({ hasText: '“Grafos” foi para a lixeira.' }),
    ).toBeVisible()
    expect(await courseFiles(page)).toEqual([])
    const trashed = Object.keys(await vaultFiles(page)).filter((path) =>
      path.startsWith('.studydom/trash/'),
    )
    expect(trashed.some((path) => path.endsWith('/files/courses/grafos/assets/figura.svg'))).toBe(
      true,
    )

    // Nothing of it is offered any more.
    await press(page, 'Mod+k')
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
    await page.keyboard.type('Vértices')
    await expect(palette.getByRole('option', { name: /^Vértices/ })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // "Desfazer", right after.
    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect(row(page)).toContainText('1 de 2 aulas')
    expect(await courseFiles(page)).toContain('courses/grafos/01-vertices.md')
  })

  test('from the presentation, beside its notes, with a lesson being written elsewhere; restored from the trash with its history', async ({
    app,
  }) => {
    test.setTimeout(120_000)
    await app.page.setViewportSize({ width: 1440, height: 900 })
    const page = await createVault(app)

    // A lesson in Escrever, with text typed and not yet saved.
    await go(page, '#/courses/grafos/02-arvores?escrever')
    const editor = page.locator('.crs-reader .note-prose[contenteditable="true"]')
    await expect(editor).toContainText('Uma árvore é conexa.')
    await editor.locator('p').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Digitado agora.')

    // The presentation, read, with the notes beside it.
    await page.getByRole('button', { name: 'Voltar a ler' }).click()
    // Read mode comes after the text is saved; the breadcrumb is used once it is there.
    await expect(page.locator('.crs-reader .note-prose[contenteditable="true"]')).toHaveCount(0)
    await page.getByRole('link', { name: 'Grafos', exact: true }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toBeVisible()
    await page.getByRole('button', { name: 'Notas ao lado' }).click()
    await expect(page.locator('.app-beside')).toBeVisible()

    // No button on the presentation itself: the course's "⋯" has it, last.
    await expect(page.getByRole('button', { name: 'Mover curso para a lixeira' })).toHaveCount(0)
    const more = page.getByRole('button', { name: 'Mais ações do curso' })
    const trash = page.getByRole('menuitem', { name: 'Mover curso para a lixeira' })
    await more.click()
    await expect(page.getByRole('menuitem').last()).toHaveText('Mover curso para a lixeira')
    // Cancelar gives the keyboard back to the course's "⋯".
    await trash.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
    await expect(more).toBeFocused()
    await more.click()
    await trash.click()
    await confirm(page)

    // The course pane goes back to Cursos; the notes stay; nothing typed was lost.
    await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toBeFocused()
    await expect(page.locator('.app-beside')).toHaveCount(0)
    await expect(page.locator('.app-pane')).toHaveCount(2)
    expect(await courseFiles(page)).toEqual([])
    const all = await vaultFiles(page)
    const saved = Object.entries(all).find(([path]) =>
      path.endsWith('/files/courses/grafos/02-arvores.md'),
    )?.[1]
    expect(saved).toContain('Digitado agora.')
    await expect.poll(() => reviewCounts(page)).toEqual({ due: '0', fresh: '0' })

    // Restored from Notas › Lixeira: progress, the card due and the mark come back.
    await press(page, 'Mod+k')
    await page.keyboard.type('abrir lixeira')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Lixeira' })).toBeVisible()
    await page.getByRole('button', { name: 'Restaurar grafos' }).click()
    await expect(page.getByRole('button', { name: 'Restaurar grafos' })).toHaveCount(0)
    expect(await courseFiles(page)).toContain('courses/grafos/02-arvores.md')
    await expect.poll(() => reviewCounts(page)).toEqual({ due: '1', fresh: '1' })
    await go(page, '#/courses')
    await expect(row(page)).toContainText('1 de 2 aulas')
    await go(page, '#/courses/grafos/01-vertices')
    await expect(page.locator('.crs-reader mark.rm-mark')).toHaveText('bipartidos')
    await go(page, '#/courses/grafos/02-arvores')
    await expect(page.locator('.crs-reader .note-prose')).toContainText('Digitado agora.')
  })

  test('two panes on the course both go back to Cursos; the palette asks too', async ({ app }) => {
    test.setTimeout(90_000)
    await app.page.setViewportSize({ width: 1440, height: 900 })
    const page = await createVault(app)
    // The course beside (Shift opens it beside: Ctrl+click is a right click on macOS), then in the
    // first pane too.
    await go(page, '#/courses')
    await row(page)
      .locator('.crs-card-link')
      .click({ modifiers: ['Shift'] })
    await expect(page.locator('.app-pane')).toHaveCount(2)
    await page.locator('.app-pane').first().locator('.crs-card-link', { hasText: 'Grafos' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Grafos' })).toHaveCount(2)

    await press(page, 'Mod+k')
    await page.keyboard.type('Mover curso para a lixeira')
    await page.keyboard.press('Enter')
    await confirm(page)

    await expect(page.getByRole('heading', { level: 1, name: 'Cursos' })).toHaveCount(2)
    await expect(row(page)).toHaveCount(0)
    expect(await courseFiles(page)).toEqual([])
  })
})
