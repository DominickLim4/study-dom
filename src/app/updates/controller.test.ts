import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppUpdate, AppUpdates } from '@/platform/types'
import { CHECK_EVERY_MS, FIRST_CHECK_MS, RETRY_MS } from './app-update'
import { startAppUpdates, type AppUpdateController } from './controller'

/** Published versions, one answer per check: a version, null (latest) or an error. */
function fakeUpdates(...answers: (string | null | Error)[]) {
  const installs: string[] = []
  const restarts: string[] = []
  let installError: Error | null = null
  // As on Windows by default: the installer closes the app, and the installation never returns.
  // As on a Mac when set: the new version is in place, and the app may open it.
  let installsReturn = false
  const check = vi.fn((): Promise<AppUpdate | null> => {
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (answer === undefined || answer === null) return Promise.resolve(null)
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve({
      version: answer,
      install: () => {
        installs.push(answer)
        if (installError !== null) return Promise.reject(installError)
        return installsReturn ? Promise.resolve() : new Promise<void>(() => undefined)
      },
      restart: () => {
        restarts.push(answer)
        return Promise.resolve()
      },
    })
  })
  const updates: AppUpdates = { check }
  return {
    updates,
    check,
    installs,
    restarts,
    failInstalls(error: Error | null) {
      installError = error
    },
    returnFromInstalls() {
      installsReturn = true
    },
  }
}

let controller: AppUpdateController | undefined
let wake: (() => void) | null = null

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-07T09:00:00Z'))
  wake = null
})

afterEach(() => {
  controller?.stop()
  controller = undefined
  vi.useRealTimers()
})

function start(
  updates: AppUpdates,
  flush: () => Promise<boolean> = () => Promise.resolve(true),
): AppUpdateController {
  controller = startAppUpdates({
    updates,
    flush,
    onWake: (listener) => {
      wake = listener
      return () => {
        wake = null
      }
    },
  })
  return controller
}

/** Lets the promises of a step settle. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
}

describe('looking for a new version', () => {
  it('looks a little after opening, then every six hours', async () => {
    const fake = fakeUpdates(null)
    const app = start(fake.updates)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS - 1)
    expect(fake.check).not.toHaveBeenCalled()
    expect(app.getSnapshot().check).toBe('idle')
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.check).toHaveBeenCalledTimes(1)
    expect(app.getSnapshot()).toEqual({ check: 'done', found: null })

    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1)
    expect(fake.check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.check).toHaveBeenCalledTimes(2)
  })

  it('tells who listens about the version found', async () => {
    const fake = fakeUpdates('0.25.0')
    const app = start(fake.updates)
    const listener = vi.fn()
    app.subscribe(listener)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(listener).toHaveBeenCalled()
    expect(app.getSnapshot()).toEqual({
      check: 'done',
      found: { version: '0.25.0', step: 'available' },
    })
  })

  it('a failed look changes nothing else and tries again later', async () => {
    const fake = fakeUpdates(new Error('offline'), null)
    const app = start(fake.updates)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(app.getSnapshot()).toEqual({ check: 'failed', found: null })
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(fake.check).toHaveBeenCalledTimes(2)
    expect(app.getSnapshot()).toEqual({ check: 'done', found: null })
  })

  it('looks when the computer wakes up after the time passed, not before', async () => {
    const fake = fakeUpdates(null)
    start(fake.updates)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(fake.check).toHaveBeenCalledTimes(1)

    wake?.()
    await settle()
    expect(fake.check).toHaveBeenCalledTimes(1)

    // Asleep: the clock moves, the timers did not run.
    vi.setSystemTime(Date.now() + CHECK_EVERY_MS + 60_000)
    wake?.()
    await settle()
    expect(fake.check).toHaveBeenCalledTimes(2)
  })

  it('looks now when asked, once even if asked twice', async () => {
    const fake = fakeUpdates('0.25.0')
    const app = start(fake.updates)
    const first = app.checkNow()
    expect(app.getSnapshot().check).toBe('checking')
    const second = app.checkNow()
    await Promise.all([first, second])
    expect(fake.check).toHaveBeenCalledTimes(1)
    expect(app.getSnapshot().found?.version).toBe('0.25.0')
    // The look asked for counts: the one after opening is not due anymore.
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(fake.check).toHaveBeenCalledTimes(1)
  })

  it('stops looking when stopped', async () => {
    const fake = fakeUpdates(null)
    const app = start(fake.updates)
    app.stop()
    expect(wake).toBeNull()
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2)
    expect(fake.check).not.toHaveBeenCalled()
  })
})

describe('installing the version found', () => {
  it('saves the open edits first, then installs', async () => {
    const fake = fakeUpdates('0.25.0')
    const order: string[] = []
    const app = start(fake.updates, () => {
      order.push('flush')
      return Promise.resolve(true)
    })
    await app.checkNow()
    void app.apply()
    await settle()
    expect(order).toEqual(['flush'])
    expect(fake.installs).toEqual(['0.25.0'])
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'installing' })
  })

  it('installs nothing while text stays unsaved', async () => {
    const fake = fakeUpdates('0.25.0')
    const app = start(fake.updates, () => Promise.resolve(false))
    await app.checkNow()
    await app.apply()
    expect(fake.installs).toEqual([])
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'blocked' })
  })

  it('a failed download or signature is reported; trying again looks again first', async () => {
    const fake = fakeUpdates('0.25.0', '0.25.1')
    fake.failInstalls(new Error('signature'))
    const app = start(fake.updates)
    await app.checkNow()
    await app.apply()
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'failed' })

    fake.failInstalls(null)
    void app.apply()
    await settle()
    expect(fake.check).toHaveBeenCalledTimes(2)
    expect(fake.installs).toEqual(['0.25.0', '0.25.1'])
    expect(app.getSnapshot().found).toEqual({ version: '0.25.1', step: 'installing' })
  })

  it('trying again when the version is gone or the look fails ends quietly', async () => {
    const fake = fakeUpdates('0.25.0', null)
    fake.failInstalls(new Error('network'))
    const app = start(fake.updates)
    await app.checkNow()
    await app.apply()
    await app.apply()
    expect(app.getSnapshot()).toEqual({ check: 'done', found: null })

    const offline = fakeUpdates('0.25.0', new Error('offline'))
    offline.failInstalls(new Error('network'))
    app.stop()
    const again = start(offline.updates)
    await again.checkNow()
    await again.apply()
    await again.apply()
    expect(again.getSnapshot().found).toEqual({ version: '0.25.0', step: 'failed' })
  })

  it('saves again once the new version is in place, then opens it', async () => {
    // The download takes minutes, and the person may keep typing meanwhile.
    const fake = fakeUpdates('0.25.0')
    fake.returnFromInstalls()
    const order: string[] = []
    const app = start(fake.updates, () => {
      order.push(`flush after ${String(fake.installs.length)} installs`)
      return Promise.resolve(true)
    })
    await app.checkNow()
    await app.apply()
    expect(order).toEqual(['flush after 0 installs', 'flush after 1 installs'])
    expect(fake.restarts).toEqual(['0.25.0'])
  })

  it('stays open when the text typed during the download cannot be saved', async () => {
    const fake = fakeUpdates('0.25.0')
    fake.returnFromInstalls()
    const saves = [true, false, false, true]
    const app = start(fake.updates, () => Promise.resolve(saves.shift() ?? true))
    await app.checkNow()
    await app.apply()
    expect(fake.restarts).toEqual([])
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'installed' })

    // Trying again saves and opens the version already in place, without installing it again.
    await app.apply()
    expect(fake.restarts).toEqual([])
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'installed' })
    await app.apply()
    expect(fake.installs).toEqual(['0.25.0'])
    expect(fake.restarts).toEqual(['0.25.0'])
  })

  it('keeps the version in place when a later look finds it again', async () => {
    const fake = fakeUpdates('0.25.0')
    fake.returnFromInstalls()
    const saves = [true, false]
    const app = start(fake.updates, () => Promise.resolve(saves.shift() ?? true))
    await app.checkNow()
    await app.apply()
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS)
    expect(fake.check).toHaveBeenCalledTimes(2)
    expect(app.getSnapshot().found).toEqual({ version: '0.25.0', step: 'installed' })
  })

  it('does not look again while installing', async () => {
    const fake = fakeUpdates('0.25.0')
    const app = start(fake.updates)
    await app.checkNow()
    void app.apply()
    await settle()
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2)
    await app.checkNow()
    expect(fake.check).toHaveBeenCalledTimes(1)
  })

  it('does nothing without a version found', async () => {
    const fake = fakeUpdates(null)
    const flush = vi.fn(() => Promise.resolve(true))
    const app = start(fake.updates, flush)
    await app.apply()
    expect(flush).not.toHaveBeenCalled()
    expect(app.getSnapshot()).toEqual({ check: 'idle', found: null })
  })
})
