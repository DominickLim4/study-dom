import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import {
  clearFocusSession,
  finishFocus,
  focusEndsAt,
  focusProgress,
  loadFocusSession,
  parseFocusSession,
  pauseFocus,
  resumeFocus,
  saveFocusSession,
  startFocus,
  type FocusSession,
} from './focus'
import { FOCUS_LIMITS, InvalidEventError, checkEvent, newStudiedEvent } from './log/events'
import { LOG_DIR, readEvents } from './log/log'
import { createEventOutbox, recordEvent } from './log/outbox'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'mac-a1'
const T0 = Date.UTC(2026, 11, 1, 10, 0)
const at = (minutes: number) => new Date(T0 + minutes * 60_000)
const MIN = 60_000

function start(plannedMinutes = 25): FocusSession {
  return startFocus(
    { device: DEVICE, plannedMs: plannedMinutes * MIN, subject: { kind: 'note', id: 'N1' } },
    at(0),
  )
}

describe('focus sessions', () => {
  it('counts up without a planned end and records the real time at the stop', () => {
    const session = startFocus(
      { device: DEVICE, plannedMs: 5 * MIN, countUp: true, subject: { kind: 'note', id: 'N1' } },
      at(0),
    )
    expect(session.countUp).toBe(true)
    // The ceiling is the longest session the log accepts, whatever was asked.
    expect(session.plannedMs).toBe(FOCUS_LIMITS.maxDurationMs)
    expect(parseFocusSession(JSON.parse(JSON.stringify(session)))).toEqual(session)
    expect(focusProgress(session, at(40)).complete).toBe(false)
    const finish = finishFocus(session, at(40))
    if (finish.status !== 'event') throw new Error('expected an event')
    expect(finish.event).toMatchObject({ type: 'focus', durationMs: 40 * MIN })
    expect(finish.event).not.toHaveProperty('countUp')
    // A session written without the flag reads back without it.
    expect(parseFocusSession({ ...start(), countUp: false })).toBeNull()
    expect(start().countUp).toBeUndefined()
  })

  it('counts focused time only, pauses left out', () => {
    let session = start()
    session = pauseFocus(session, at(5))
    expect(pauseFocus(session, at(6))).toBe(session)
    expect(focusProgress(session, at(9))).toEqual({
      elapsedMs: 5 * MIN,
      remainingMs: 20 * MIN,
      paused: true,
      complete: false,
    })
    expect(focusEndsAt(session)).toBeNull()
    session = resumeFocus(session, at(10))
    expect(resumeFocus(session, at(11))).toBe(session)
    expect(focusProgress(session, at(12)).elapsedMs).toBe(7 * MIN)
    expect(focusEndsAt(session)?.toISOString()).toBe(at(30).toISOString())
    expect(focusProgress(session, at(40))).toMatchObject({ elapsedMs: 25 * MIN, complete: true })
    // Pausing a complete session changes nothing.
    expect(pauseFocus(session, at(31))).toBe(session)
  })

  it('resumes after a reload with the right remaining time', async () => {
    const { local } = createMemoryPlatform()
    let session = pauseFocus(start(), at(4))
    session = resumeFocus(session, at(6))
    await saveFocusSession(local, VAULT_ID, session)
    // The page reloads at minute 11: the stored data is all there is.
    const restored = await loadFocusSession(local, VAULT_ID)
    expect(restored).toEqual(session)
    expect(focusProgress(restored ?? session, at(11)).remainingMs).toBe(16 * MIN)
    expect(JSON.parse(JSON.stringify(session))).toEqual(session)
  })

  it('becomes one event, whichever tab or reload finishes it (F1)', async () => {
    const fs = createMemoryVaultFS()
    const { local } = createMemoryPlatform()
    const outbox = createEventOutbox(local, VAULT_ID)
    const session = start()
    // Two tabs, or a reload, see the session complete at different moments.
    const first = finishFocus(session, at(26))
    const second = finishFocus(session, at(90))
    expect(first).toEqual(second)
    if (first.status !== 'event' || second.status !== 'event') throw new Error('no event')
    expect(first.event).toMatchObject({
      id: session.id,
      type: 'focus',
      at: at(25).toISOString(),
      startedAt: at(0).toISOString(),
      durationMs: 25 * MIN,
      subject: { kind: 'note', id: 'N1' },
    })
    await recordEvent(fs, outbox, DEVICE, first.event)
    await recordEvent(fs, outbox, DEVICE, second.event)
    const file = (await fs.readText(`${LOG_DIR}/${DEVICE}/2026-12.jsonl`)).text
    expect(file.trimEnd().split('\n')).toHaveLength(1)
    expect((await readEvents(fs)).events.map((event) => event.id)).toEqual([session.id])
    // Stopped early in two tabs at different moments: two lines may be written, read as one event.
    const early = start()
    for (const minute of [10, 11]) {
      const result = finishFocus(early, at(minute))
      if (result.status === 'event') await recordEvent(fs, outbox, DEVICE, result.event)
    }
    expect((await readEvents(fs)).events.filter((event) => event.id === early.id)).toHaveLength(1)
  })

  it('ends a paused session where its pause began, and discards very short ones', () => {
    const paused = pauseFocus(start(), at(3))
    const one = finishFocus(paused, at(20))
    expect(one).toEqual(finishFocus(paused, at(50)))
    expect(one).toMatchObject({
      status: 'event',
      event: { at: at(3).toISOString(), durationMs: 3 * MIN },
    })
    expect(finishFocus(start(), new Date(T0 + 30_000))).toEqual({
      status: 'too-short',
      elapsedMs: 30_000,
    })
  })

  it('refuses sessions out of bounds and events that do not add up', () => {
    expect(() =>
      startFocus({ device: DEVICE, plannedMs: FOCUS_LIMITS.maxDurationMs + 1 }, at(0)),
    ).toThrow(InvalidEventError)
    expect(() => startFocus({ device: DEVICE, plannedMs: 1000 }, at(0))).toThrow(InvalidEventError)
    expect(() => startFocus({ device: 'x/y', plannedMs: 25 * MIN }, at(0))).toThrow(
      InvalidEventError,
    )
    expect(() =>
      startFocus({ device: DEVICE, plannedMs: 25 * MIN, subject: { kind: 'note' } }, at(0)),
    ).toThrow(InvalidEventError)
    const base = { v: 1, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K9', device: DEVICE, type: 'focus' }
    expect(() =>
      checkEvent({
        ...base,
        at: at(10).toISOString(),
        startedAt: at(0).toISOString(),
        durationMs: 20 * MIN,
      }),
    ).toThrow(InvalidEventError)
    expect(() =>
      checkEvent({
        ...base,
        at: at(600).toISOString(),
        startedAt: at(0).toISOString(),
        durationMs: 5 * 60 * MIN,
      }),
    ).toThrow(InvalidEventError)
    expect(newStudiedEvent({ note: 'N1' }, DEVICE, at(0))).toMatchObject({
      type: 'studied',
      note: 'N1',
    })
    expect(() => newStudiedEvent({ note: '' }, DEVICE)).toThrow(InvalidEventError)
  })

  it('reads back only sessions it wrote, and clears only the one it finished', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadFocusSession(local, VAULT_ID)).toBeNull()
    const session = start()
    for (const bad of [
      null,
      { ...session, v: 2 },
      { ...session, pauses: [{ from: at(5).toISOString() }, { from: at(6).toISOString() }] },
      { ...session, pauses: [{ from: at(-5).toISOString() }] },
      { ...session, pauses: [{ from: at(5).toISOString(), to: at(4).toISOString() }] },
    ]) {
      expect(parseFocusSession(bad)).toBeNull()
    }
    expect(
      parseFocusSession({ ...session, subject: { kind: 'drawing', path: 'a.excalidraw' } }),
    ).toMatchObject({
      subject: { kind: 'drawing', path: 'a.excalidraw' },
    })
    await saveFocusSession(local, VAULT_ID, session)
    await clearFocusSession(local, VAULT_ID, 'another')
    expect(await loadFocusSession(local, VAULT_ID)).toEqual(session)
    await clearFocusSession(local, VAULT_ID, session.id)
    expect(await loadFocusSession(local, VAULT_ID)).toBeNull()
    await local.set(`focus-session:${VAULT_ID}`, { broken: true })
    await clearFocusSession(local, VAULT_ID, session.id)
    expect(await local.get(`focus-session:${VAULT_ID}`)).toBeUndefined()
    await clearFocusSession(local, VAULT_ID, session.id)
  })
})
