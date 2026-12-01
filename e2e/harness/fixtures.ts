import { randomUUID } from 'node:crypto'
import { test as base, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { harnessURL, type HarnessApi } from './harness-api'

export { harnessURL }

type Api = HarnessApi
type Method = keyof Api

/** Calls the harness page's API; arguments and results cross the page boundary as JSON. */
export async function call<M extends Method>(
  page: Page,
  method: M,
  ...args: Parameters<Api[M]>
): Promise<Awaited<ReturnType<Api[M]>>> {
  const result: unknown = await page.evaluate(
    async ([name, values]) => {
      const harness = window.studyDomHarness
      if (harness === undefined) throw new Error('the storage harness did not load')
      const fn = harness[name] as (...params: unknown[]) => Promise<unknown>
      return fn(...values)
    },
    [method, args] as [Method, unknown[]],
  )
  return result as Awaited<ReturnType<Api[M]>>
}

async function harnessReady(page: Page): Promise<void> {
  await page.locator('body[data-harness="ready"]').waitFor({ state: 'attached' })
}

/** A new tab of the harness, working in the given storage namespace. */
export async function openHarness(context: BrowserContext, namespace: string): Promise<Page> {
  const page = await context.newPage()
  await page.goto(`${harnessURL}?namespace=${encodeURIComponent(namespace)}`)
  await harnessReady(page)
  return page
}

export async function reloadHarness(page: Page): Promise<void> {
  await page.reload()
  await harnessReady(page)
}

/** Where a test keeps its browser profile, so it can close the browser and open it again. */
export function profilePath(testInfo: TestInfo): string {
  return testInfo.outputPath('profile')
}

/**
 * Storage tests run in a persistent profile, as a person's browser does: WebKit refuses the
 * origin private file system to the ephemeral contexts Playwright uses by default. Each test
 * also works in a storage namespace of its own, because Playwright's WebKit on macOS shares that
 * file system between profiles, and separate browser processes share no Web Locks.
 */
export const test = base.extend<{ namespace: string; storageContext: BrowserContext }>({
  namespace: async ({ browserName }, use) => {
    await use(`e2e-${browserName}-${randomUUID()}`)
  },
  storageContext: async ({ playwright, browserName, namespace }, use, testInfo) => {
    const context = await playwright[browserName].launchPersistentContext(profilePath(testInfo))
    await use(context)
    try {
      const page = await openHarness(context, namespace)
      await page.evaluate(async (folder) => {
        await (await navigator.storage.getDirectory()).removeEntry(folder, { recursive: true })
      }, namespace)
    } catch {
      // The test closed the browser itself, or left nothing behind.
    }
    await context.close()
  },
})

export { expect } from '@playwright/test'
