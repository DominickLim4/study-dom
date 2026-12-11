import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { assemblePages } from '../build/assemble-pages.ts'
import { expect, test, vaultFiles, writeVaultFile, type AppFixture } from './app/fixtures'

// The app moved from the site's root (/study-dom/, until v0.26.0) to /study-dom/app/, and the site
// took the root. People who used it there have its service worker (scope /study-dom/) and their
// vault in this origin's storage. Each test starts with the app as released, at the root
// (e2e/migration/legacy.vite.config.ts: the released worker and page controller), with a vault and
// a note, then publishes the new layout (build/assemble-pages.ts over today's build and a stand-in
// site) at the same address, and visits it in some order.

const NOTE = 'notes/Migrada.md'
const NOTE_ROUTE = '#/notes/notes/Migrada.md'
const NOTE_TEXT = 'Escrita antes da mudança.'
const OLD_CACHE = /^study-dom-app-[0-9a-f]{8,64}$/u
const SITE_HEADING = 'Site de teste do study-dom'
const greeting = /^Bo(m dia|a tarde|a noite)\./

let legacyDist = ''
let pagesDir = ''

test.beforeAll(({ browserName }, workerInfo) => {
  test.setTimeout(240_000)
  const suffix = `${browserName}-${String(workerInfo.workerIndex)}`
  legacyDist = join(workerInfo.project.outputDir, `dist-legacy-${suffix}`)
  pagesDir = join(workerInfo.project.outputDir, `pages-${suffix}`)
  // Node runs Vite's script directly: `npx` is `npx.cmd` on Windows, which execFileSync cannot start.
  execFileSync(
    process.execPath,
    [
      join('node_modules', 'vite', 'bin', 'vite.js'),
      'build',
      '--config',
      join('e2e', 'migration', 'legacy.vite.config.ts'),
      '--outDir',
      legacyDist,
      '--emptyOutDir',
      // Each worker builds its own copy; Vite would otherwise refuse a second build at once.
      '--bypass-lock',
      '--logLevel',
      'error',
    ],
    { stdio: 'pipe' },
  )
  // dist/ is today's app, built by the web server of playwright.config.ts.
  assemblePages({ app: 'dist', site: join('e2e', 'migration', 'site'), out: pagesDir })
})

function editor(page: Page) {
  return page.getByRole('textbox', { name: /^Texto da nota/ })
}

async function scopes(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((registration) => registration.scope),
  )
}

async function cacheNames(page: Page): Promise<string[]> {
  return page.evaluate(() => caches.keys())
}

async function controllerScript(page: Page): Promise<string | null> {
  return page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null)
}

async function noteText(page: Page): Promise<string | undefined> {
  const entry = Object.entries(await vaultFiles(page)).find(
    ([name]) => name.normalize('NFC') === NOTE,
  )?.[1]
  return entry?.slice(entry.indexOf(' ') + 1)
}

/** The app as released, at the root: a vault with a note, its worker in control. */
async function useOldApp(app: AppFixture): Promise<void> {
  const { page, server } = app
  server.servePages(legacyDist)
  await page.goto(server.pagesUrl)
  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await writeVaultFile(page, NOTE, `${NOTE_TEXT}\n`)
  // The released app's page does not join its worker by itself: a load that begins while the first
  // worker installs and arrives after the worker took over the open pages stays out of it (see
  // joinActiveWorker in src/app/offline/controller.ts). The next load starts with the worker
  // active, so it is under the worker from the start.
  await expect
    .poll(
      () =>
        page.evaluate(
          async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null,
        ),
      { timeout: 30_000 },
    )
    .toBe('activated')
  // A new load, so the app reads the note written behind its back.
  await page.goto(`${server.origin}/blank`)
  await page.goto(`${server.pagesUrl}${NOTE_ROUTE}`)
  await expect(editor(page)).toContainText(NOTE_TEXT)
  await expect
    .poll(() => controllerScript(page), { timeout: 30_000 })
    .toBe(`${server.pagesUrl}sw.js`)
  expect(await scopes(page)).toEqual([server.pagesUrl])
  expect((await cacheNames(page)).filter((name) => OLD_CACHE.test(name))).toHaveLength(1)
  // The old app looks for a new version when it starts. That look ends before the new layout is
  // published (a deploy comes at some later moment), or it would already find the new one.
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update()
  })
}

/** The new layout is published at the same address. */
function publishNewLayout(app: AppFixture): void {
  app.server.servePages(pagesDir)
}

/** The old registration is gone with its caches; the app's own worker controls `page`. */
async function expectRetired(app: AppFixture, page: Page): Promise<void> {
  await expect.poll(() => scopes(page), { timeout: 30_000 }).toEqual([app.server.url])
  await expect
    .poll(async () => (await cacheNames(page)).filter((name) => OLD_CACHE.test(name)), {
      timeout: 30_000,
    })
    .toEqual([])
}

async function expectAppWorker(app: AppFixture, page: Page): Promise<void> {
  await expect
    .poll(() => controllerScript(page), { timeout: 30_000 })
    .toBe(`${app.server.url}sw.js`)
}

async function expectNoteInApp(app: AppFixture, page: Page, text = NOTE_TEXT): Promise<void> {
  await expect(page).toHaveURL(`${app.server.url}${NOTE_ROUTE}`, { timeout: 30_000 })
  await expect(page.getByRole('heading', { level: 1, name: 'Migrada' })).toBeVisible()
  await expect(editor(page)).toContainText(text)
}

/** No offer of a new version: the old worker is not a version of the app at its new address. */
async function expectNoUpdateOffer(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Atualizar' })).toHaveCount(0)
}

test.describe('moving the app from the site root to app/', () => {
  test.describe.configure({ timeout: 120_000 })

  test('an open tab of the old app saves, moves to the same note in the app, and works offline', async ({
    app,
  }) => {
    const { page, server } = app
    await useOldApp(app)
    // Typed just before the move: the old tab must save it before it is moved.
    await editor(page).locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' E digitada no último instante.')

    publishNewLayout(app)
    // What the old app's own update check (or the browser, on a navigation) does.
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update()
    })

    await expectNoteInApp(app, page, `${NOTE_TEXT} E digitada no último instante.`)
    expect(await noteText(page)).toBe(`${NOTE_TEXT} E digitada no último instante.\n`)
    await expectRetired(app, page)
    await expectAppWorker(app, page)
    await expectNoUpdateOffer(page)

    // The app at its new address opens offline, with the note.
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const names = (await caches.keys()).filter((name) => name.startsWith('study-dom-app:'))
            let count = 0
            for (const name of names) count += (await (await caches.open(name)).keys()).length
            return count
          }),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0)
    await page.reload()
    await expect(editor(page)).toContainText(NOTE_TEXT)
    server.setReachable(false)
    await app.context.setOffline(true)
    await page.reload()
    await expectNoteInApp(app, page, `${NOTE_TEXT} E digitada no último instante.`)
    await app.context.setOffline(false)
    server.setReachable(true)

    // The root is the site's from now on.
    await page.goto(server.pagesUrl)
    await expect(page.getByRole('heading', { level: 1, name: SITE_HEADING })).toBeVisible()
    await expect(page).toHaveURL(server.pagesUrl)
  })

  test('old address first: the visit lands in the app; later plain visits show the site', async ({
    app,
  }) => {
    const { page, server } = app
    await useOldApp(app)
    await page.goto(`${server.origin}/blank`)
    publishNewLayout(app)

    // The old worker still answers this visit with the old app from its cache; it retires right
    // away and the tab, an app the person opened, goes to the app.
    await page.goto(server.pagesUrl)
    await expect(page).toHaveURL(server.url, { timeout: 30_000 })
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await expectRetired(app, page)
    await expectAppWorker(app, page)
    await expectNoUpdateOffer(page)

    await page.goto(server.pagesUrl)
    await expect(page.getByRole('heading', { level: 1, name: SITE_HEADING })).toBeVisible()
    await page.goto(`${server.pagesUrl}precos/`)
    await expect(page.getByRole('heading', { level: 1, name: 'Preços' })).toBeVisible()

    // A link to a note of the app at its old address.
    await page.goto(`${server.pagesUrl}${NOTE_ROUTE}`)
    await expectNoteInApp(app, page)
  })

  test('new address first: the app opens the same vault, and the old worker retires', async ({
    app,
  }) => {
    const { page, server } = app
    await useOldApp(app)
    await page.goto(`${server.origin}/blank`)
    publishNewLayout(app)

    await page.goto(`${server.url}${NOTE_ROUTE}`)
    await expectNoteInApp(app, page)
    await expectRetired(app, page)
    await expectAppWorker(app, page)
    await expectNoUpdateOffer(page)

    await page.goto(server.pagesUrl)
    await expect(page.getByRole('heading', { level: 1, name: SITE_HEADING })).toBeVisible()
    await expect(page).toHaveURL(server.pagesUrl)
  })

  test('a route of the app at the old address first: it opens there in the app', async ({
    app,
  }) => {
    const { page, server } = app
    await useOldApp(app)
    await page.goto(`${server.origin}/blank`)
    publishNewLayout(app)

    await page.goto(`${server.pagesUrl}${NOTE_ROUTE}`)
    await expectNoteInApp(app, page)
    await expectRetired(app, page)
    await expectAppWorker(app, page)

    // Again, now that the root is the site's: the address of a route still opens the app.
    await page.goto(`${server.pagesUrl}#/review`)
    await expect(page).toHaveURL(`${server.url}#/review`)
  })

  test('the app installed from the old address opens in the app', async ({ app }) => {
    const { page, server } = app
    await useOldApp(app)
    await page.goto(`${server.origin}/blank`)
    publishNewLayout(app)
    // Retires the old worker first, so the old address answers with the site.
    await page.goto(server.url)
    await expectRetired(app, page)

    // Its window opens the old start_url; it runs standalone (iOS says so on navigator).
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true })
    })
    await page.goto(server.pagesUrl)
    await expect(page).toHaveURL(server.url)
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  })

  test("the old worker, kept alive, never touches the app's worker or its caches", async ({
    app,
  }) => {
    const { page, server } = app
    await useOldApp(app)
    await page.goto(`${server.origin}/blank`)
    publishNewLayout(app)
    // The old worker's new version cannot be fetched for now: it stays, in control of the root.
    server.setUnavailable([`${new URL(server.pagesUrl).pathname}sw.js`])

    await page.goto(`${server.url}${NOTE_ROUTE}`)
    await expectNoteInApp(app, page)
    await expectAppWorker(app, page)
    await expectNoUpdateOffer(page)
    const ownCaches = async () =>
      (await cacheNames(page)).filter((name) => name.startsWith('study-dom-app:')).sort()
    await expect.poll(ownCaches, { timeout: 30_000 }).toHaveLength(1)
    const kept = await ownCaches()
    expect(await scopes(page)).toEqual(expect.arrayContaining([server.pagesUrl, server.url]))

    // The old app, from the old worker's cache, in another tab: it asks its worker to delete the
    // caches of other builds 3 s after it starts.
    const old = await app.context.newPage()
    await old.goto(server.pagesUrl)
    await expect(old.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await old.waitForTimeout(5_000)
    expect(await controllerScript(old)).toBe(`${server.pagesUrl}sw.js`)
    expect(await ownCaches()).toEqual(kept)
    await page.reload()
    await expectNoteInApp(app, page)

    // Once the retiring worker can be fetched, the app at its new address has the old worker
    // look for it, and the old tab is carried over.
    server.setUnavailable([])
    await page.reload()
    await expectNoteInApp(app, page)
    await expectRetired(app, page)
    await expect(old).toHaveURL(server.url, { timeout: 30_000 })
    expect(await ownCaches()).toEqual(kept)
  })
})
