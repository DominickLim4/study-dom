import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base } from '@playwright/test'
import { DEVICE_DEFAULTS, writeDeviceValues, type AppFixture } from '../app/fixtures'
import { blankPath, startAppServer } from '../app/static-server'

// The app fixture of the performance specs: like e2e/app/fixtures.ts (the built app on an origin
// of its own, a persistent profile, the same device defaults), but the profile lives in a short
// temporary folder. On Windows, Chromium's Cache Storage fails under a long profile path (a
// profile under a worktree's test-results/ is ~137 characters), so the service worker's install
// fails and it never controls the page; the measurements need it, as in real use.

export const test = base.extend<{ app: AppFixture }>({
  app: async ({ playwright, browserName, viewport }, use) => {
    const server = await startAppServer()
    const profile = mkdtempSync(join(tmpdir(), 'sdp-'))
    const context = await playwright[browserName].launchPersistentContext(profile, {
      viewport: viewport ?? { width: 1280, height: 800 },
    })
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto(`${server.origin}${blankPath}`)
    await writeDeviceValues(page, DEVICE_DEFAULTS)
    const open = async (target = page) => {
      await target.goto(server.url)
      await target.getByRole('heading', { level: 1 }).waitFor()
    }
    await use({
      // Not watched here: the measurements leave the content policy to the test suite.
      violations: [],
      server,
      context,
      page,
      open,
      newTab: async () => {
        const tab = await context.newPage()
        await open(tab)
        return tab
      },
    })
    await context.close().catch(() => undefined)
    await server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  },
})

export { expect } from '@playwright/test'
