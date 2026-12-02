import type { BrowserContext, Route } from '@playwright/test'
import { expect, test as appTest } from './fixtures'

/**
 * Keeps a test's browser on the local origin: no request may reach a real host. Requests to the
 * hosts a test fakes (see `fake`) are answered by the test; any other request to another origin is
 * aborted before it leaves and recorded, and so is every request the browser makes to a host that
 * is neither local nor faked (seen at the context level, frames and workers included), so the test
 * can fail on it.
 *
 * WebKit does not route the requests of a page that a service worker controls: they would go to
 * the real hosts. So the app runs here without one (as in a private window).
 */
export interface NetworkGuard {
  /** Answers every request to `origin` (scheme and host, no path) with `handler`. */
  fake: (origin: string, handler: (route: Route) => Promise<void> | void) => Promise<void>
  /** Requests to another origin that were not answered by a fake. */
  escaped: () => string[]
}

function isLocalScheme(url: string): boolean {
  return (
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url.startsWith('about:') ||
    url.startsWith('chrome-extension:')
  )
}

export async function guardNetwork(
  context: BrowserContext,
  localOrigin: string,
): Promise<NetworkGuard> {
  const faked = new Set<string>()
  const escaped = new Set<string>()
  const outside = (url: string) => !isLocalScheme(url) && new URL(url).origin !== localOrigin

  await context.addInitScript(() => {
    ServiceWorkerContainer.prototype.register = () =>
      Promise.reject(new Error('service workers are off in this test'))
  })
  // Registered first, so it runs last: the fakes registered later take precedence.
  await context.route(
    (url) => outside(url.href),
    async (route) => {
      escaped.add(route.request().url())
      await route.abort('blockedbyclient')
    },
  )
  context.on('request', (request) => {
    const url = request.url()
    if (!outside(url)) return
    if (faked.has(new URL(url).origin)) return
    escaped.add(url)
  })

  return {
    async fake(origin, handler) {
      faked.add(new URL(origin).origin)
      await context.route(`${origin}/**`, handler)
    },
    escaped: () => [...escaped],
  }
}

/**
 * The app fixture with the network guarded: a test fails if any request it made reached (or tried
 * to reach) another origin than the app's, other than those its fakes answered.
 */
export const test = appTest.extend<{ net: NetworkGuard }>({
  net: [
    async ({ app }, use) => {
      const guard = await guardNetwork(app.context, app.server.origin)
      await use(guard)
      expect(guard.escaped(), 'requests to a host that is neither local nor faked').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
