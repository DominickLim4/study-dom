import { describe, expect, it } from 'vitest'
import {
  CHECK_EVERY_MS,
  FIRST_CHECK_MS,
  NOTHING_CHECKED,
  RETRY_MS,
  checkDelay,
  nextAppUpdateState,
  type AppUpdateEvent,
  type AppUpdateState,
} from './app-update'

function run(...events: AppUpdateEvent[]): AppUpdateState {
  return events.reduce(nextAppUpdateState, NOTHING_CHECKED)
}

describe('when the app looks for a new version', () => {
  it('looks a little after opening, so the start comes first', () => {
    expect(checkDelay(null, 0)).toBe(FIRST_CHECK_MS)
    expect(FIRST_CHECK_MS).toBeGreaterThan(0)
    expect(FIRST_CHECK_MS).toBeLessThanOrEqual(60_000)
  })

  it('then every six hours after a check that worked', () => {
    expect(CHECK_EVERY_MS).toBe(6 * 60 * 60_000)
    const at = 1_000_000
    expect(checkDelay({ at, ok: true }, at)).toBe(CHECK_EVERY_MS)
    expect(checkDelay({ at, ok: true }, at + 60_000)).toBe(CHECK_EVERY_MS - 60_000)
  })

  it('sooner after a check that failed (no network), still without hurry', () => {
    const at = 1_000_000
    expect(RETRY_MS).toBeLessThan(CHECK_EVERY_MS)
    expect(RETRY_MS).toBeGreaterThanOrEqual(5 * 60_000)
    expect(checkDelay({ at, ok: false }, at)).toBe(RETRY_MS)
  })

  it('at once when the time already passed (the computer slept)', () => {
    const at = 1_000_000
    expect(checkDelay({ at, ok: true }, at + CHECK_EVERY_MS)).toBe(0)
    expect(checkDelay({ at, ok: true }, at + 3 * CHECK_EVERY_MS)).toBe(0)
    expect(checkDelay({ at, ok: false }, at + RETRY_MS + 1)).toBe(0)
  })

  it('never waits longer than the interval when the clock went back', () => {
    const at = 10 * CHECK_EVERY_MS
    expect(checkDelay({ at, ok: true }, at - 3 * CHECK_EVERY_MS)).toBe(CHECK_EVERY_MS)
    expect(checkDelay({ at, ok: false }, at - CHECK_EVERY_MS)).toBe(RETRY_MS)
  })
})

describe('the state of the update', () => {
  it('starts with nothing checked and nothing found', () => {
    expect(NOTHING_CHECKED).toEqual({ check: 'idle', found: null })
  })

  it('says it is looking, then that this is the latest version', () => {
    expect(run({ type: 'checking' })).toEqual({ check: 'checking', found: null })
    expect(run({ type: 'checking' }, { type: 'latest' })).toEqual({ check: 'done', found: null })
  })

  it('keeps the version found', () => {
    expect(run({ type: 'checking' }, { type: 'found', version: '0.25.0' })).toEqual({
      check: 'done',
      found: { version: '0.25.0', step: 'available' },
    })
  })

  it('keeps a version found while a later check fails (no network)', () => {
    const state = run(
      { type: 'checking' },
      { type: 'found', version: '0.25.0' },
      { type: 'checking' },
      { type: 'check-failed' },
    )
    expect(state).toEqual({ check: 'failed', found: { version: '0.25.0', step: 'available' } })
  })

  it('a newer version found replaces the one waiting', () => {
    const state = run({ type: 'found', version: '0.25.0' }, { type: 'found', version: '0.26.0' })
    expect(state.found).toEqual({ version: '0.26.0', step: 'available' })
  })

  it('forgets a version that is no longer published', () => {
    expect(run({ type: 'found', version: '0.25.0' }, { type: 'latest' }).found).toBeNull()
  })

  it('accepting saves, downloads and installs; unsaved text stops it', () => {
    const accepted = run({ type: 'found', version: '0.25.0' }, { type: 'accept' })
    expect(accepted.found).toEqual({ version: '0.25.0', step: 'installing' })
    expect(nextAppUpdateState(accepted, { type: 'unsaved' }).found).toEqual({
      version: '0.25.0',
      step: 'blocked',
    })
  })

  it('a failed download or signature leaves the version waiting, to try again', () => {
    const failed = run(
      { type: 'found', version: '0.25.0' },
      { type: 'accept' },
      { type: 'install-failed' },
    )
    expect(failed.found).toEqual({ version: '0.25.0', step: 'failed' })
    expect(nextAppUpdateState(failed, { type: 'accept' }).found?.step).toBe('installing')
    const blocked = run(
      { type: 'found', version: '0.25.0' },
      { type: 'accept' },
      { type: 'unsaved' },
    )
    expect(nextAppUpdateState(blocked, { type: 'accept' }).found?.step).toBe('installing')
  })

  it('a later check of the same version keeps what happened to it', () => {
    const failed = run(
      { type: 'found', version: '0.25.0' },
      { type: 'accept' },
      { type: 'install-failed' },
      { type: 'checking' },
      { type: 'found', version: '0.25.0' },
    )
    expect(failed.found).toEqual({ version: '0.25.0', step: 'failed' })
    const other = nextAppUpdateState(failed, { type: 'found', version: '0.25.1' })
    expect(other.found).toEqual({ version: '0.25.1', step: 'available' })
  })

  it('a version in place while text typed meanwhile stays unsaved waits for the next start', () => {
    const installed = run(
      { type: 'found', version: '0.25.0' },
      { type: 'accept' },
      { type: 'installed-unsaved' },
    )
    expect(installed.found).toEqual({ version: '0.25.0', step: 'installed' })
    // It is on the disk already: no later look or answer takes it back.
    for (const event of [
      { type: 'checking' },
      { type: 'found', version: '0.26.0' },
      { type: 'latest' },
      { type: 'check-failed' },
      { type: 'accept' },
      { type: 'unsaved' },
      { type: 'install-failed' },
      { type: 'installed-unsaved' },
    ] satisfies AppUpdateEvent[]) {
      expect(nextAppUpdateState(installed, event)).toBe(installed)
    }
    expect(run({ type: 'installed-unsaved' })).toBe(NOTHING_CHECKED)
  })

  it('nothing interrupts an installation under way', () => {
    const installing = run({ type: 'found', version: '0.25.0' }, { type: 'accept' })
    for (const event of [
      { type: 'checking' },
      { type: 'found', version: '0.26.0' },
      { type: 'latest' },
      { type: 'check-failed' },
      { type: 'accept' },
    ] satisfies AppUpdateEvent[]) {
      expect(nextAppUpdateState(installing, event)).toBe(installing)
    }
  })

  it('ignores events that do not apply', () => {
    expect(run({ type: 'accept' })).toBe(NOTHING_CHECKED)
    expect(run({ type: 'unsaved' })).toBe(NOTHING_CHECKED)
    expect(run({ type: 'install-failed' })).toBe(NOTHING_CHECKED)
    const available = run({ type: 'found', version: '0.25.0' })
    expect(nextAppUpdateState(available, { type: 'unsaved' })).toBe(available)
    expect(nextAppUpdateState(available, { type: 'install-failed' })).toBe(available)
  })
})
