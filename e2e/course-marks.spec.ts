import type { Page } from '@playwright/test'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The course screen's highlighter and "Notas ao lado", in the built app: a passage marked and
// commented stays after a reload, lives in the event log and never in the lesson, and follows the
// passage when the lesson's text changes; the notes open beside the course with their tree on the
// outer edge, take a note, swap sides and close back to the course as it was.

const greeting = /^Bo(m dia|a tarde|a noite)\./

const LESSON = 'courses/grafos/01-vertices.md'

const lessonFile = (before = '') =>
  [
    '---',
    'type: lesson',
    'id: l-01',
    'course: c-grafos',
    'title: "Vértices e arestas"',
    '---',
    before,
    'Um grafo tem vértices ligados por arestas.',
    '',
    'Uma árvore é um grafo conexo sem ciclos.',
    '',
  ].join('\n')

const files: Record<string, string> = {
  'courses/grafos/course.md': [
    '---',
    'type: course',
    'id: c-grafos',
    'title: "Grafos"',
    '---',
    'Um curso curto sobre grafos.',
    '',
    '- [[01-vertices|Vértices e arestas]]',
    '',
  ].join('\n'),
  [LESSON]: lessonFile(),
  'Rascunho.md': 'Uma nota minha.\n',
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

async function openLesson(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/courses/grafos/01-vertices'
  })
  await expect(page.getByRole('heading', { level: 1, name: 'Vértices e arestas' })).toBeVisible()
  await expect(page.locator('.note-prose')).toContainText('conexo sem ciclos')
}

/** Selects `needle` in the lesson's text, as a pointer leaves a selection. */
async function select(page: Page, needle: string): Promise<void> {
  await page.evaluate((wanted) => {
    const prose = document.querySelector('.note-prose')
    if (prose === null) throw new Error('no lesson text')
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(wanted) ?? -1
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + wanted.length)
      document.getSelection()?.removeAllRanges()
      document.getSelection()?.addRange(range)
      return
    }
    throw new Error(`"${wanted}" not in the text`)
  }, needle)
}

const marks = (page: Page) => page.locator('.note-prose mark.rm-mark')

test.describe('the highlighter of a lesson', () => {
  test('marks and comments a passage; it stays after a reload and follows an edited lesson', async ({
    app,
  }) => {
    test.setTimeout(90_000)
    const page = await createVault(app)
    await openLesson(page)
    // The lesson's file as it is (its time and its text): marking must not touch it.
    const untouched = (await vaultFiles(page))[LESSON]

    await select(page, 'grafo conexo')
    await page
      .getByRole('toolbar', { name: 'Marca-texto' })
      .getByRole('button', { name: 'Marcar em verde' })
      .click()
    await expect(marks(page)).toHaveText(['grafo conexo'])
    await expect(marks(page).first()).toHaveAttribute('data-color', 'green')

    await marks(page).first().click()
    const card = page.getByRole('dialog', { name: 'Marca verde' })
    await card.getByRole('button', { name: 'Comentar' }).click()
    await page.getByRole('textbox', { name: 'Comentário' }).fill('Conexo: um caminho entre todos.')
    await card.getByRole('button', { name: 'Salvar' }).click()
    await expect(card.getByText('Conexo: um caminho entre todos.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card).toBeHidden()

    // In the event log, never in the lesson.
    await expect
      .poll(async () => {
        const all = await vaultFiles(page)
        return Object.entries(all).some(
          ([path, text]) => path.startsWith('.studydom/log/') && text.includes('"type":"mark"'),
        )
      })
      .toBe(true)
    expect((await vaultFiles(page))[LESSON]).toBe(untouched)

    await page.reload()
    await openLesson(page)
    await expect(marks(page)).toHaveText(['grafo conexo'])
    await marks(page).first().hover()
    await expect(page.getByRole('tooltip')).toHaveText('Conexo: um caminho entre todos.')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toBeHidden()

    // The lesson changes behind the app's back: a paragraph before the passage.
    await writeVaultFile(page, LESSON, lessonFile('Primeiro, uma palavra de abertura.\n'))
    await page.reload()
    await openLesson(page)
    await expect(page.locator('.note-prose')).toContainText('palavra de abertura')
    await expect(marks(page)).toHaveText(['grafo conexo'])
    await expect(page.getByRole('button', { name: 'Marcas (1)' })).toBeVisible()
  })
})

test.describe('notes beside a course', () => {
  test('open beside, write a note, swap sides, close back to the course', async ({ app }) => {
    test.setTimeout(90_000)
    await app.page.setViewportSize({ width: 1440, height: 900 })
    const page = await createVault(app)
    await openLesson(page)

    const button = page.getByRole('button', { name: 'Notas ao lado' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    const beside = page.locator('.app-beside')
    await expect(beside).toHaveAttribute('data-notes-side', 'right')
    const tree = beside.getByRole('complementary', { name: 'Minhas notas' })
    await expect(tree).toBeVisible()
    // Course | note | tree: the tree is the rightmost.
    const courseBox = await page.locator('.crs-reader').boundingBox()
    const treeBox = await tree.boundingBox()
    const paneBox = await beside.locator('.app-beside-pane').boundingBox()
    expect(courseBox?.x ?? 0).toBeLessThan(paneBox?.x ?? 0)
    expect(paneBox?.x ?? 0).toBeLessThan(treeBox?.x ?? 0)
    // The shell's own tree gives way.
    await expect(
      page.locator('.app-sidebar').getByRole('complementary', { name: 'Minhas notas' }),
    ).toHaveCount(0)

    // A note from the tree opens beside the course, and takes text.
    await tree.getByText('Rascunho', { exact: true }).click()
    const editor = beside.locator('.note-prose[contenteditable="true"]')
    await expect(editor).toContainText('Uma nota minha.')
    await editor.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Anotado ao lado da aula.')
    await expect
      .poll(async () => (await vaultFiles(page))['Rascunho.md'] ?? '')
      .toContain('Anotado ao lado da aula.')
    await expect(page.getByRole('heading', { level: 1, name: 'Vértices e arestas' })).toBeVisible()

    // Swap: the notes go left, the tree to the far left, the topics to the course's right edge.
    await page.getByRole('button', { name: 'Trocar de lado' }).click()
    await expect(beside).toHaveAttribute('data-notes-side', 'left')
    await expect(page.locator('.crs-reader')).toHaveAttribute('data-topics-side', 'end')
    const treeLeft = await beside.getByRole('complementary', { name: 'Minhas notas' }).boundingBox()
    const paneLeft = await beside.locator('.app-beside-pane').boundingBox()
    const courseLeft = await page.locator('.crs-reader').boundingBox()
    expect(treeLeft?.x ?? 0).toBeLessThan(paneLeft?.x ?? 0)
    expect(paneLeft?.x ?? 0).toBeLessThan(courseLeft?.x ?? 0)

    // The side is remembered: closing and opening again keeps it.
    await button.click()
    await expect(page.locator('.app-beside')).toHaveCount(0)
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.crs-reader')).toHaveAttribute('data-topics-side', 'start')
    await expect(page.getByRole('heading', { level: 1, name: 'Vértices e arestas' })).toBeVisible()
    await button.click()
    await expect(page.locator('.app-beside')).toHaveAttribute('data-notes-side', 'left')
  })
})
