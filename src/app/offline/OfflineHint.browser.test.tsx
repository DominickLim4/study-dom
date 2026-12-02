import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { FileGroup } from '@/service-worker/protocol'
import { inactiveOffline, type OfflineController, type OfflineSnapshot } from './controller'
import { OfflineHint, OfflineProvider } from './OfflineContext'

const NOT_DOWNLOADED = /ainda não foi baixada neste navegador/u

let root: Root | undefined
let online = true

beforeEach(() => {
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
})

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** A controller whose only state is the part of the app the worker last could not give. */
function controllerWith(missing: FileGroup | null): OfflineController {
  const snapshot: OfflineSnapshot = { ...inactiveOffline.getSnapshot(), support: 'on', missing }
  return { ...inactiveOffline, getSnapshot: () => snapshot }
}

function mount(controller: OfflineController, onOnline: () => void): void {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  root.render(
    <OfflineProvider controller={controller}>
      <OfflineHint onOnline={onOnline} />
    </OfflineProvider>,
  )
}

describe('OfflineHint', () => {
  it('tries again when the network comes back', async () => {
    online = false
    const onOnline = vi.fn()
    mount(controllerWith('notes'), onOnline)
    await expect.element(page.getByText(NOT_DOWNLOADED)).toBeVisible()
    expect(onOnline).not.toHaveBeenCalled()

    online = true
    window.dispatchEvent(new Event('online'))
    await expect.poll(() => onOnline.mock.calls.length).toBe(1)
  })

  it('keeps trying while online and the part is still reported missing', async () => {
    // The attempt made as the network came back found none yet; no change of state follows.
    const onOnline = vi.fn()
    mount(controllerWith('notes'), onOnline)
    await expect.element(page.getByText(NOT_DOWNLOADED)).toBeVisible()
    expect(onOnline).not.toHaveBeenCalled()
    await expect.poll(() => onOnline.mock.calls.length, { timeout: 5000 }).toBe(1)
  })

  it('stays quiet while online with nothing missing', async () => {
    const onOnline = vi.fn()
    mount(controllerWith(null), onOnline)
    await new Promise((resolve) => setTimeout(resolve, 2500))
    expect(onOnline).not.toHaveBeenCalled()
    expect(document.body.textContent).toBe('')
  })
})
