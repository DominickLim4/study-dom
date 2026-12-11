import type { Page } from '@playwright/test'
import {
  expect,
  readDeviceValue,
  test,
  vaultFiles,
  writeVaultFile,
  type AppFixture,
} from './app/fixtures'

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
  'Rascunho.md': 'Uma nota minha. Veja [[Outra]].\n',
  'Outra.md': 'A outra nota.\n',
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

    // In the event log, never in the lesson. The comment is an event of its own, written after the
    // mark's: reloaded before it, the lesson shows the mark first and the comment a moment later,
    // and a pointer that came to rest on the mark in between gets no balloon.
    await expect
      .poll(async () => {
        const logged = Object.entries(await vaultFiles(page))
          .filter(([path]) => path.startsWith('.studydom/log/'))
          .map(([, text]) => text)
          .join('\n')
        return {
          mark: logged.includes('"type":"mark"'),
          comment: logged.includes('Conexo: um caminho entre todos.'),
        }
      })
      .toEqual({ mark: true, comment: true })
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

test.describe('a note chosen in the notes beside a course', () => {
  for (const side of ['right', 'left'] as const) {
    test(`opens in the notes, never over the course (notes on the ${side})`, async ({ app }) => {
      test.setTimeout(90_000)
      await app.page.setViewportSize({ width: 1440, height: 900 })
      const page = await createVault(app)
      // The pane that will show the course showed this note before: its tab stays in that pane.
      await page.evaluate(() => {
        location.hash = '#/notes/Rascunho.md'
      })
      await expect(page.locator('.note-prose')).toContainText('Uma nota minha.')
      await openLesson(page)

      const button = page.getByRole('button', { name: 'Notas ao lado' })
      await button.click()
      const beside = page.locator('.app-beside')
      await expect(beside).toHaveAttribute('data-notes-side', 'right')
      if (side === 'left') {
        await page.getByRole('button', { name: 'Trocar de lado' }).click()
        await expect(beside).toHaveAttribute('data-notes-side', 'left')
      }
      const course = page.locator('.crs-reader')
      const notes = beside.locator('.app-beside-pane')
      const intact = async () => {
        await expect(beside).toHaveAttribute('data-notes-side', side)
        await expect(
          course.getByRole('heading', { level: 1, name: 'Vértices e arestas' }),
        ).toBeVisible()
      }

      // From the recent notes of the notes pane.
      await notes.getByText('Rascunho', { exact: true }).first().click()
      await expect(notes.locator('.note-prose')).toContainText('Uma nota minha.')
      await intact()

      // From the tree beside, after reading in the course (the course had the focus).
      await course.locator('.note-prose').click()
      await beside.getByRole('tree', { name: 'Minhas notas' }).getByText('Rascunho').click()
      await expect(notes.locator('.note-prose')).toContainText('Uma nota minha.')
      await intact()

      // Back and forward stay in the notes pane.
      await page.goBack()
      await intact()
      await page.goForward()
      await expect(notes.locator('.note-prose')).toContainText('Uma nota minha.')
      await intact()

      // A link inside the note.
      await notes.locator('.note-prose').getByRole('link', { name: 'Outra' }).click()
      await expect(notes.locator('.note-prose')).toContainText('A outra nota.')
      await intact()

      // The tree by the keyboard.
      const tree = beside.getByRole('tree', { name: 'Minhas notas' })
      await tree.getByRole('treeitem', { name: 'Rascunho' }).focus()
      await page.keyboard.press('Enter')
      await expect(notes.locator('.note-prose')).toContainText('Uma nota minha.')
      await intact()

      // The palette, with the notes pane in focus (the modifier the app announces).
      await notes.locator('.note-prose').click()
      const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
      await page.keyboard.press(`${announced?.startsWith('Meta') === true ? 'Meta' : 'Control'}+k`)
      const palette = page.getByRole('dialog', { name: 'Paleta de comandos' })
      await expect(palette).toBeVisible()
      await page.keyboard.type('Outra')
      await expect(palette.getByRole('option', { name: /^Outra/ }).first()).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(notes.locator('.note-prose')).toContainText('A outra nota.')
      await intact()

      // A new note, from the recent notes of the notes pane.
      await notes.getByRole('link', { name: 'Notas recentes' }).click()
      await notes.getByRole('button', { name: 'Nova nota' }).click()
      await expect(notes.locator('.note-prose[contenteditable="true"]')).toBeVisible()
      await intact()
    })
  }
})

test.describe('the columns beside a course', () => {
  for (const side of ['right', 'left'] as const) {
    test(`fold and come back on their own, and stay so (notes on the ${side})`, async ({ app }) => {
      test.setTimeout(90_000)
      // Wide enough for both columns beside their text (below, the topics are a drawer).
      await app.page.setViewportSize({ width: 1920, height: 1000 })
      const page = await createVault(app)
      await openLesson(page)
      await page.getByRole('button', { name: 'Notas ao lado' }).click()
      const beside = page.locator('.app-beside')
      await expect(beside).toHaveAttribute('data-notes-side', 'right')
      if (side === 'left') {
        await page.getByRole('button', { name: 'Trocar de lado' }).click()
        await expect(beside).toHaveAttribute('data-notes-side', 'left')
      }
      const reader = page.locator('.crs-reader')
      const text = page.locator('.crs-reader-main')
      const notes = beside.locator('.app-beside-pane')
      const tree = beside.getByRole('complementary', { name: 'Minhas notas' })
      await expect(reader).toHaveAttribute('data-topics', 'side')
      await expect(tree).toBeVisible()
      const textWide = (await text.boundingBox())?.width ?? 0
      const notesWide = (await notes.boundingBox())?.width ?? 0

      // The tree folds by its own button; the topics stay; the note takes the width.
      const hideTree = beside.getByRole('button', { name: 'Recolher a árvore de notas' })
      await expect(hideTree).toHaveAttribute('aria-expanded', 'true')
      await hideTree.click()
      await expect(tree).toHaveCount(0)
      const showTree = beside.getByRole('button', { name: 'Mostrar a árvore de notas' })
      await expect(showTree).toHaveAttribute('aria-expanded', 'false')
      await expect(showTree).toBeFocused()
      await expect(reader).toHaveAttribute('data-topics', 'side')
      expect((await notes.boundingBox())?.width ?? 0).toBeGreaterThan(notesWide + 100)
      // The app's own sidebar is untouched.
      await expect(page.locator('.app-shell')).toHaveAttribute('data-sidebar', 'expanded')

      // The topics fold by theirs; the tree stays folded; the text takes the width.
      const hideTopics = reader.getByRole('button', { name: 'Recolher tópicos' })
      await expect(hideTopics).toHaveAttribute('aria-expanded', 'true')
      await hideTopics.click()
      await expect(reader).toHaveAttribute('data-topics', 'hidden')
      const showTopics = reader.getByRole('button', { name: 'Mostrar tópicos' })
      await expect(showTopics).toHaveAttribute('aria-expanded', 'false')
      await expect(showTopics).toBeFocused()
      expect((await text.boundingBox())?.width ?? 0).toBeGreaterThan(textWide + 100)
      await expect(tree).toHaveCount(0)

      // Both stay folded after a reload (this device), on the same side.
      // The device has it: it is written right after the click, and a reload a few milliseconds
      // later, faster than any hand, would come before it.
      await expect
        .poll(() => readDeviceValue(page, 'notes-beside'))
        .toMatchObject({ side, topics: false, tree: false })
      await page.reload()
      await expect(
        reader.getByRole('heading', { level: 1, name: 'Vértices e arestas' }),
      ).toBeVisible()
      await expect(beside).toHaveAttribute('data-notes-side', side)
      await expect(reader).toHaveAttribute('data-topics', 'hidden')
      await expect(tree).toHaveCount(0)

      // The tree comes back by the keyboard; the topics stay folded.
      await beside.getByRole('button', { name: 'Mostrar a árvore de notas' }).focus()
      await page.keyboard.press('Enter')
      await expect(tree).toBeVisible()
      await expect(hideTree).toBeFocused()
      await expect(reader).toHaveAttribute('data-topics', 'hidden')

      // The course read alone keeps its own choice: there its topics were never folded.
      const pair = page.getByRole('button', { name: 'Notas ao lado' })
      await pair.click()
      await expect(beside).toHaveCount(0)
      await expect(reader).toHaveAttribute('data-topics', 'side')
      // Beside the notes again, they are folded as they were left; they come back.
      await pair.click()
      await expect(beside).toHaveAttribute('data-notes-side', side)
      await expect(reader).toHaveAttribute('data-topics', 'hidden')
      await reader.getByRole('button', { name: 'Mostrar tópicos' }).click()
      await expect(reader).toHaveAttribute('data-topics', 'side')
      await expect(reader.getByRole('button', { name: 'Recolher tópicos' })).toBeFocused()
    })
  }
})
