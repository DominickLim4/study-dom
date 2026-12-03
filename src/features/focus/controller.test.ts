import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import type { LocalStore, VaultFS } from '@/platform/types'
import { createEventOutbox, focusStoreKey, recordEvent, type FocusEvent } from '@/vault'
import {
  clampMinutes,
  clockText,
  createFocusController,
  suggestedBreakMinutes,
  type FocusController,
} from './controller'

// The focus controller over the real session model, the real log and a clock the test moves.

const DEVICE = 'web-aaaaaaaaaaaa'
const VAULT = 'v1'
const MIN = 60_000

function clock(start = Date.parse('2026-12-01T10:00:00.000Z')) {
  let time = start
  return {
    now: () => new Date(time),
    advance: (ms: number) => {
      time += ms
    },
  }
}

function controller(local: LocalStore, fs: VaultFS, now: () => Date, broadcast?: () => void) {
  const outbox = createEventOutbox(local, VAULT)
  const recorded: FocusEvent[] = []
  const focus = createFocusController({
    local,
    vaultId: VAULT,
    device: () => Promise.resolve(DEVICE),
    record: (event) => {
      recorded.push(event)
      return recordEvent(fs, outbox, DEVICE, event)
    },
    ...(broadcast === undefined ? {} : { broadcast }),
    now,
  })
  return { focus, recorded }
}

/** Lets the controller's own promises (storage, the log) run. */
async function settle(): Promise<void> {
  for (let n = 0; n < 20; n++) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function focusLines(fs: VaultFS): Promise<string[]> {
  const lines: string[] = []
  if ((await fs.stat('.studydom/log')) === null) return lines
  for (const entry of await fs.list('.studydom/log', { recursive: true })) {
    if (entry.kind !== 'file') continue
    const { text } = await fs.readText(entry.path)
    lines.push(...text.split('\n').filter((line) => line.includes('"type":"focus"')))
  }
  return lines
}

function remaining(focus: FocusController): number | undefined {
  return focus.getState().progress?.remainingMs
}

describe('the focus timer', () => {
  it('keeps the right time across a reload, pauses not counted', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    const first = controller(local, fs, time.now).focus
    await first.start(25 * MIN, { kind: 'note', path: 'notes/a.md' })
    time.advance(5 * MIN)
    first.tick()
    expect(remaining(first)).toBe(20 * MIN)
    await first.pause()
    time.advance(10 * MIN) // paused: not counted
    await first.resume()
    time.advance(3 * MIN)

    // A reload: a new controller reads the stored session.
    const reloaded = controller(local, fs, time.now).focus
    await reloaded.refresh()
    expect(reloaded.getState().session?.subject).toEqual({ kind: 'note', path: 'notes/a.md' })
    expect(remaining(reloaded)).toBe(17 * MIN)
    expect(reloaded.getState().progress?.paused).toBe(false)
    expect(await focusLines(fs)).toEqual([])
  })

  it('writes one event when two tabs watch the session reach its time', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    let broadcasts = 0
    const a = controller(local, fs, time.now, () => {
      broadcasts++
    })
    const b = controller(local, fs, time.now)
    await a.focus.start(2 * MIN)
    await b.focus.refresh()
    expect(b.focus.getState().session?.id).toBe(a.focus.getState().session?.id)

    time.advance(2 * MIN + 1000)
    a.focus.tick()
    b.focus.tick()
    await settle()
    expect(a.recorded.length + b.recorded.length).toBeGreaterThanOrEqual(1)
    expect(await focusLines(fs)).toHaveLength(1)
    expect(a.focus.getState().notice).toEqual({ kind: 'recorded', minutes: 2, completed: true })
    expect(a.focus.getState().session).toBeNull()
    expect(await local.get(focusStoreKey(VAULT))).toBeUndefined()
    expect(broadcasts).toBeGreaterThan(0)
    // Ticking on: nothing more.
    a.focus.tick()
    await b.focus.refresh()
    await settle()
    expect(await focusLines(fs)).toHaveLength(1)
  })

  it('finishes a session whose time ran out while the app was closed, at its planned end', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    const first = controller(local, fs, time.now).focus
    await first.start(30 * MIN)
    time.advance(3 * 60 * MIN)
    const later = controller(local, fs, time.now)
    await later.focus.refresh()
    await settle()
    expect(later.recorded).toHaveLength(1)
    expect(later.recorded[0]?.durationMs).toBe(30 * MIN)
    expect(later.focus.getState().notice).toMatchObject({ kind: 'recorded', minutes: 30 })
  })

  it('discards a session stopped before the minimum, and records one stopped after it', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    const { focus, recorded } = controller(local, fs, time.now)
    await focus.start(25 * MIN)
    time.advance(30_000)
    await focus.stop()
    expect(focus.getState()).toMatchObject({ session: null, notice: { kind: 'too-short' } })
    expect(recorded).toEqual([])

    await focus.start(25 * MIN)
    expect(focus.getState().notice).toBeNull()
    time.advance(7 * MIN)
    await focus.stop()
    expect(focus.getState().notice).toEqual({ kind: 'recorded', minutes: 7, completed: false })
    expect(await focusLines(fs)).toHaveLength(1)
  })

  it('counts up until stopped, records the real time and suggests a break of about a fifth', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    const { focus, recorded } = controller(local, fs, time.now)
    await focus.start(25 * MIN, undefined, { countUp: true })
    expect(focus.getState().session?.countUp).toBe(true)
    // Long past what a planned session of 25 min would have been: still running.
    time.advance(40 * MIN)
    focus.tick()
    await settle()
    expect(focus.getState().session).not.toBeNull()
    await focus.stop()
    expect(recorded[0]?.durationMs).toBe(40 * MIN)
    expect(focus.getState().notice).toEqual({
      kind: 'recorded',
      minutes: 40,
      completed: false,
      breakMinutes: 8,
    })
    expect(suggestedBreakMinutes(2)).toBe(1)
    expect(suggestedBreakMinutes(52)).toBe(10)
  })

  it('changes or clears the subject of the running session', async () => {
    const { local } = createMemoryPlatform()
    const fs = createMemoryVaultFS()
    const time = clock()
    const { focus } = controller(local, fs, time.now)
    await focus.setSubject(null) // nothing running: nothing happens
    await focus.start(25 * MIN, { kind: 'problem', id: 'p1' })
    await focus.setSubject(null)
    expect(focus.getState().session?.subject).toBeUndefined()
    await focus.setSubject({ kind: 'lesson', id: 'l1' })
    const again = controller(local, fs, time.now).focus
    await again.refresh()
    expect(again.getState().session?.subject).toEqual({ kind: 'lesson', id: 'l1' })
    await again.stop()
    await focus.refresh()
    expect(focus.getState().session).toBeNull()
    await focus.pause()
    await focus.resume()
    await focus.stop()
    expect(focus.getState().session).toBeNull()
  })

  it('says when the log could not take the event', async () => {
    const { local } = createMemoryPlatform()
    const time = clock()
    const focus = createFocusController({
      local,
      vaultId: VAULT,
      device: () => Promise.resolve(DEVICE),
      record: () => Promise.reject(new Error('no')),
      now: time.now,
    })
    await focus.start(5 * MIN)
    time.advance(5 * MIN)
    focus.tick()
    await settle()
    expect(focus.getState().notice).toEqual({ kind: 'failed' })
  })

  it('clamps lengths and writes the clock', () => {
    expect(clampMinutes(0)).toBe(1)
    expect(clampMinutes(1000)).toBe(240)
    expect(clampMinutes(Number.NaN)).toBe(1)
    expect(clampMinutes(24.6)).toBe(25)
    expect(clockText(25 * MIN)).toBe('25:00')
    expect(clockText(61_500)).toBe('01:02')
    expect(clockText(90 * MIN)).toBe('1:30:00')
    expect(clockText(-5)).toBe('00:00')
  })
})
