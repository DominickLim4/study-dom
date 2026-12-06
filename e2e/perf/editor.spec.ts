import type { Page } from '@playwright/test'
import { expect, test } from './fixture'
import { bigNote, shortNote, syntheticNotes, titlesOf, wordCount } from './data'
import {
  RUNS,
  installProbes,
  perfState,
  record,
  resetProbes,
  summarize,
  waitForIndexReady,
  writeFiles,
} from './probes'
import {
  createVault,
  greeting,
  longTasksSince,
  noteHash,
  noteShown,
  summarizeRuns,
  timeTo,
  typeAndMeasure,
  type TypingRun,
} from './steps'

// The note editor with two notes of about 50,000 words each (in a vault of 300 notes):
// opening one from Início, switching between the two, and typing in the middle of one, with a
// short note as the baseline. Typing latency is key press → end of the next frame, per key.

const BIG_WORDS = 50_000
const A = { path: 'notes/Longa A.md', title: 'Longa A', marker: 'A' }
const B = { path: 'notes/Longa B.md', title: 'Longa B', marker: 'B' }
const SHORT = { path: 'notes/Curta.md', title: 'Curta', marker: 'C' }
const TEXT = 'digitando no meio de uma nota grande para medir a latencia '

async function goHome(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/'
  })
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await page.waitForTimeout(500)
}

/** Puts the caret at the end of paragraph `nth` of the note on screen. */
async function caretIn(page: Page, title: string, nth: number): Promise<void> {
  const paragraphs = page.locator(`[aria-label="Texto da nota ${title}"] > p`)
  const paragraph = paragraphs.nth(nth % (await paragraphs.count()))
  await paragraph.scrollIntoViewIfNeeded({ timeout: 10_000 })
  await page.waitForTimeout(300)
  const box = await paragraph.boundingBox()
  if (box === null) throw new Error('no paragraph')
  await page.mouse.click(box.x + box.width - 2, box.y + box.height - 6)
  await page.waitForTimeout(300)
}

async function typingRuns(page: Page, title: string, nth: number): Promise<TypingRun[]> {
  const runs: TypingRun[] = []
  for (let run = 0; run < RUNS; run++) {
    await caretIn(page, title, nth + run)
    runs.push(await typeAndMeasure(page, TEXT))
  }
  return runs
}

test.describe('editor', () => {
  test('big notes: open, switch and type @firefox', async ({ app, browserName }) => {
    const { page } = app
    await installProbes(page)
    await createVault(app)
    const notes = syntheticNotes(300)
    const targets = titlesOf(notes)
    const big = {
      [A.path]: bigNote(BIG_WORDS, A.marker, 11, targets),
      [B.path]: bigNote(BIG_WORDS, B.marker, 12, targets),
      [SHORT.path]: shortNote(SHORT.marker),
    }
    await writeFiles(page, { ...notes, ...big })
    await page.goto(app.server.url)
    await waitForIndexReady(page)
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()

    // Opening the big note from Início.
    const open: number[] = []
    const openTasks = []
    for (let run = 0; run < RUNS; run++) {
      await goHome(page)
      await resetProbes(page)
      const since = await page.evaluate(() => performance.now())
      open.push(await timeTo(page, noteHash(A.path), noteShown(A.title, A.marker)))
      await page.waitForTimeout(1000)
      openTasks.push(longTasksSince(await perfState(page), since))
    }
    // The short note, the same way.
    const openShort: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await goHome(page)
      openShort.push(await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker)))
    }

    // Switching between the two big notes.
    await timeTo(page, noteHash(A.path), noteShown(A.title, A.marker))
    await page.waitForTimeout(1000)
    const switchToB: number[] = []
    const switchToA: number[] = []
    const switchTasks = []
    for (let run = 0; run < RUNS; run++) {
      await resetProbes(page)
      const since = await page.evaluate(() => performance.now())
      switchToB.push(await timeTo(page, noteHash(B.path), noteShown(B.title, B.marker)))
      await page.waitForTimeout(800)
      switchToA.push(await timeTo(page, noteHash(A.path), noteShown(A.title, A.marker)))
      await page.waitForTimeout(800)
      switchTasks.push(longTasksSince(await perfState(page), since))
    }

    // Typing in the middle of the big note, then in the short one.
    const paragraphs = await page.locator(`[aria-label="Texto da nota ${A.title}"] > p`).count()
    const domNodes = await page.evaluate(() => document.querySelectorAll('*').length)
    const bigTyping = await typingRuns(page, A.title, Math.floor(paragraphs / 2))
    await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker))
    await page.waitForTimeout(800)
    const shortTyping = await typingRuns(page, SHORT.title, 2)

    const result = {
      bigNote: {
        words: wordCount(big[A.path] ?? ''),
        kb: Math.round((big[A.path] ?? '').length / 1024),
        paragraphs,
        pageDomNodes: domNodes,
      },
      openBig: summarize(open),
      openBigLongTasks: summarizeRuns(openTasks),
      openShort: summarize(openShort),
      switchToB: summarize(switchToB),
      switchToA: summarize(switchToA),
      switchLongTasks: summarizeRuns(switchTasks),
      typingBig: summarizeRuns(bigTyping),
      typingShort: summarizeRuns(shortTyping),
      raw: { open, openShort, switchToB, switchToA, bigTyping, shortTyping },
    }
    record(`editor-${browserName}`, 'big-notes', result)
    console.log(JSON.stringify({ ...result, raw: undefined }, null, 1))
  })

  test('React commits per key in the big note', async ({ app, browserName }) => {
    const { page } = app
    await installProbes(page)
    await createVault(app)
    const notes = syntheticNotes(300)
    await writeFiles(page, {
      ...notes,
      [A.path]: bigNote(BIG_WORDS, A.marker, 11, titlesOf(notes)),
      [SHORT.path]: shortNote(SHORT.marker),
    })
    await page.evaluate(() => {
      sessionStorage.setItem('perf-react', '1')
    })
    await page.goto(app.server.url)
    await waitForIndexReady(page)
    await timeTo(page, noteHash(A.path), noteShown(A.title, A.marker))
    await page.waitForTimeout(1000)
    const paragraphs = await page.locator(`[aria-label="Texto da nota ${A.title}"] > p`).count()
    await caretIn(page, A.title, Math.floor(paragraphs / 2))
    const big = await typeAndMeasure(page, TEXT.slice(0, 20))
    await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker))
    await page.waitForTimeout(800)
    await caretIn(page, SHORT.title, 2)
    const short = await typeAndMeasure(page, TEXT.slice(0, 20))
    record(`editor-${browserName}`, 'react-commits', { big, short })
    console.log(JSON.stringify({ big, short }, null, 1))
  })
})
