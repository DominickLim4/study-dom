import type { Page } from '@playwright/test'
import { writeDeviceValues, type AppFixture } from '../app/fixtures'
import { expect, test } from './fixture'
import { blankPath } from '../app/static-server'
import { shortNote, syntheticNotes, syntheticProblems } from './data'
import {
  RUNS,
  installProbes,
  perfState,
  record,
  resetProbes,
  summarize,
  vaultId,
  waitForIndexReady,
  writeFiles,
} from './probes'
import {
  createVault,
  greeting,
  keyTo,
  longTasksSince,
  noteHash,
  noteShown,
  summarizeRuns,
  timeTo,
  typeAndMeasure,
  type KeyTiming,
} from './steps'

// The palette, the notes tree and the lists, with a vault of 2,000 notes and 300 problems
// (2,000 notes in about 40 folders on two levels; broken links and orphans for Saúde dos dados).

const SHORT = { path: 'notes/Curta.md', title: 'Curta', marker: 'C' }

async function goHome(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/'
  })
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await page.waitForTimeout(500)
}

async function modKey(page: Page): Promise<'Meta' | 'Control'> {
  const announced = await page.locator('.app-search').getAttribute('aria-keyshortcuts')
  return announced?.startsWith('Meta') === true ? 'Meta' : 'Control'
}

/** Every folder under notes/ of `files`. */
function foldersOf(files: Record<string, string>): string[] {
  const folders = new Set<string>()
  for (const path of Object.keys(files)) {
    const parts = path.split('/')
    for (let end = 2; end < parts.length; end++) folders.add(parts.slice(0, end).join('/'))
  }
  return [...folders].filter((folder) => folder.startsWith('notes/'))
}

interface TreeLoad {
  firstScreen: number
  indexReady: number
  rowsShown: number
  rows: number
  domNodes: number
  longTaskMs: number
  longTaskMax: number
}

/** Reloads the app with `expanded` as the open folders of the tree; times until all rows show. */
async function treeLoad(app: AppFixture, id: string, expanded: string[], rows: number) {
  const { page } = app
  await page.goto(`${app.server.origin}${blankPath}`)
  await writeDeviceValues(page, { [`file-tree-expanded:${id}`]: expanded.sort() })
  await page.goto(app.server.url)
  const indexReady = await waitForIndexReady(page)
  const shown = await page.waitForFunction(
    (wanted) =>
      new Promise<number>((resolve) => {
        const tick = () => {
          if (document.querySelectorAll('[role="treeitem"]').length >= wanted) {
            requestAnimationFrame(() => {
              resolve(performance.now())
            })
            return
          }
          requestAnimationFrame(tick)
        }
        tick()
      }),
    rows,
    { timeout: 120_000 },
  )
  const rowsShown = await shown.jsonValue()
  await page.waitForTimeout(1500)
  const state = await perfState(page)
  const tasks = state.longtasks
  return {
    firstScreen: state.marks['firstScreen'] ?? Number.NaN,
    indexReady,
    rowsShown,
    rows: await page.locator('[role="treeitem"]').count(),
    domNodes: await page.evaluate(() => document.querySelectorAll('*').length),
    longTaskMs: Math.round(tasks.reduce((sum, task) => sum + task.ms, 0)),
    longTaskMax: Math.round(tasks.reduce((max, task) => Math.max(max, task.ms), 0)),
  } satisfies TreeLoad
}

test.describe('palette, tree and lists', () => {
  test('a vault of 2,000 notes and 300 problems', async ({ app, browserName }) => {
    const { page } = app
    await installProbes(page)
    await createVault(app)
    const id = await vaultId(page)
    const notes = syntheticNotes(2000)
    const problems = syntheticProblems(300)
    await writeFiles(page, { ...notes, ...problems, [SHORT.path]: shortNote(SHORT.marker) })
    await page.goto(app.server.url)
    await waitForIndexReady(page)
    await goHome(page)
    // The problems' catalog is read once after the first ready; let it settle.
    await page.waitForTimeout(3000)
    const mod = await modKey(page)

    // ---- palette: open it, then the first and the second key ----
    const openPalette: KeyTiming[] = []
    const firstKey: KeyTiming[] = []
    const secondKey: KeyTiming[] = []
    for (let run = 0; run < RUNS; run++) {
      await page.evaluate(() => {
        ;(document.activeElement as HTMLElement | null)?.blur()
      })
      await resetProbes(page)
      openPalette.push(
        await keyTo(
          page,
          `${mod}+k`,
          `document.querySelector('[cmdk-input]') !== null`,
          'body',
          800,
        ),
      )
      firstKey.push(
        await keyTo(
          page,
          'g',
          `document.querySelector('[cmdk-input]')?.value === 'g'`,
          '[cmdk-list]',
        ),
      )
      secondKey.push(
        await keyTo(
          page,
          'r',
          `document.querySelector('[cmdk-input]')?.value === 'gr'`,
          '[cmdk-list]',
        ),
      )
      const events = (await perfState(page)).events
      ;(firstKey[run] as KeyTiming & { slowEvents?: number }).slowEvents = events.length
      await page.keyboard.press('Escape')
      await expect(page.locator('[cmdk-input]')).toHaveCount(0)
      await page.waitForTimeout(500)
    }
    const paletteItems = { afterGr: 0 }
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('gr')
    await page.waitForTimeout(1000)
    paletteItems.afterGr = await page.locator('[cmdk-item]').count()
    await page.keyboard.press('Escape')

    // ---- Problemas with 300 problems, and Saúde dos dados ----
    const problemsList: number[] = []
    const health: number[] = []
    const problemsTasks = []
    const healthTasks = []
    for (let run = 0; run < RUNS; run++) {
      await goHome(page)
      await resetProbes(page)
      let since = await page.evaluate(() => performance.now())
      problemsList.push(
        await timeTo(page, '#/problems', `document.querySelectorAll('.prob-row').length >= 300`),
      )
      await page.waitForTimeout(800)
      problemsTasks.push(longTasksSince(await perfState(page), since))
      await goHome(page)
      await resetProbes(page)
      since = await page.evaluate(() => performance.now())
      health.push(await timeTo(page, '#/saude', `document.querySelectorAll('.hl-row').length > 0`))
      await page.waitForTimeout(800)
      healthTasks.push(longTasksSince(await perfState(page), since))
    }
    const healthRows = await page.locator('.hl-row').count()
    const healthHeading = await page.locator('.hl-lede').first().textContent()
    await page.evaluate(() => {
      location.hash = '#/problems'
    })
    await expect(page.locator('.prob-row')).toHaveCount(300)
    const problemsDom = await page.evaluate(() => document.querySelectorAll('*').length)

    // ---- typing in a short note, tree folded ----
    await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker))
    await page.waitForTimeout(800)
    const typingFolded = []
    for (let run = 0; run < RUNS; run++) {
      await page.locator(`[aria-label="Texto da nota ${SHORT.title}"] > p`).nth(2).click()
      typingFolded.push(await typeAndMeasure(page, 'texto novo numa nota curta '))
    }

    // ---- the tree: opening the app with every folder open, against all folded ----
    const folders = foldersOf({ ...notes, [SHORT.path]: '' })
    const allRows = Object.keys(notes).length + folders.length
    const folded: TreeLoad[] = []
    const unfolded: TreeLoad[] = []
    for (let run = 0; run < RUNS; run++) {
      folded.push(await treeLoad(app, id, [], 1))
      unfolded.push(await treeLoad(app, id, folders, allRows))
    }

    // Typing in the short note with the whole tree open in the sidebar.
    await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker))
    await page.waitForTimeout(1500)
    const typingUnfolded = []
    for (let run = 0; run < RUNS; run++) {
      await page.locator(`[aria-label="Texto da nota ${SHORT.title}"] > p`).nth(2).click()
      typingUnfolded.push(await typeAndMeasure(page, 'texto novo numa nota curta '))
    }

    // "*" on a first-level folder opens all of its siblings at once.
    const star: KeyTiming[] = []
    for (let run = 0; run < RUNS; run++) {
      await page.goto(`${app.server.origin}${blankPath}`)
      await writeDeviceValues(page, { [`file-tree-expanded:${id}`]: [] })
      await page.goto(app.server.url)
      await waitForIndexReady(page)
      await goHome(page)
      const first = page.getByRole('treeitem').first()
      await first.focus()
      const before = await page.getByRole('treeitem').count()
      star.push(
        await keyTo(
          page,
          '*',
          `document.querySelectorAll('[role="treeitem"]').length > ${String(before)}`,
          '[role="tree"]',
          2000,
        ),
      )
    }
    const afterStar = await page.getByRole('treeitem').count()

    const result = {
      vault: { notes: Object.keys(notes).length, problems: 300, folders: folders.length },
      palette: {
        open: summarizeRuns(openPalette),
        firstKey: summarizeRuns(firstKey),
        secondKey: summarizeRuns(secondKey),
        itemsAfterGr: paletteItems.afterGr,
      },
      problemsList: summarize(problemsList),
      problemsLongTasks: summarizeRuns(problemsTasks),
      problemsDom,
      health: summarize(health),
      healthLongTasks: summarizeRuns(healthTasks),
      healthRows,
      healthHeading,
      typingFolded: summarizeRuns(typingFolded),
      typingUnfolded: summarizeRuns(typingUnfolded),
      treeFolded: summarizeRuns(folded),
      treeUnfolded: summarizeRuns(unfolded),
      starKey: summarizeRuns(star),
      rowsAfterStar: afterStar,
      raw: { openPalette, firstKey, secondKey, problemsList, health, folded, unfolded, star },
    }
    record(`lists-${browserName}`, '2000', result)
    console.log(JSON.stringify({ ...result, raw: undefined }, null, 1))
  })
})
