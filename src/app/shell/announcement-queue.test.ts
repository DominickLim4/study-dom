import { describe, expect, it } from 'vitest'
import {
  EMPTY_LINE,
  announceTo,
  dismissFrom,
  isHeld,
  setHolding,
  type HeldSummary,
  type LineState,
} from './announcement-queue'

const summary: HeldSummary = (held) =>
  held.length === 1
    ? { message: `While: ${held[0] ?? ''}` }
    : { message: `While: ${String(held.length)}`, details: { title: 'While', items: [...held] } }

const say = (
  state: LineState,
  message: string,
  tone: 'positive' | 'negative' = 'positive',
  extras = {},
) => announceTo(state, message, tone, extras, summary)

describe('the status line queue', () => {
  it('shows, waits and dismisses as before when nothing is held', () => {
    let line = say(EMPTY_LINE, 'Saved')
    expect(line.current?.message).toBe('Saved')
    line = say(line, 'Level 2', 'positive', { wait: true })
    expect(line.current?.message).toBe('Saved')
    line = dismissFrom(line, line.current?.id ?? -1)
    expect(line.current?.message).toBe('Level 2')
    expect(dismissFrom(line, 999)).toBe(line)
  })

  it('holds non-error news while holding and tells it once when the hold ends', () => {
    let line = setHolding(EMPTY_LINE, true, summary)
    expect(setHolding(line, true, summary)).toBe(line)
    line = say(line, 'Task done')
    line = say(line, 'Badge: Owl', 'positive', { wait: true })
    expect(line.current).toBeNull()
    expect(line.held).toEqual(['Task done', 'Badge: Owl'])
    line = setHolding(line, false, summary)
    expect(line.current).toMatchObject({
      message: 'While: 2',
      details: { items: ['Task done', 'Badge: Owl'] },
    })
    expect(line.held).toEqual([])
    expect(line.breaks).toBe(1)
    // Told once: dismissing it leaves nothing behind.
    line = dismissFrom(line, line.current?.id ?? -1)
    expect(line.current).toBeNull()
  })

  it('never holds an error, an action or a list (T2)', () => {
    let line = setHolding(EMPTY_LINE, true, summary)
    line = say(line, 'Could not save', 'negative')
    expect(line.current?.message).toBe('Could not save')
    expect(isHeld(line, 'positive', { action: { label: 'Undo', run: () => undefined } })).toBe(
      false,
    )
    expect(isHeld(line, 'positive', { details: { title: 't', items: [] } })).toBe(false)
    expect(isHeld(line, 'negative', {})).toBe(false)
    expect(isHeld(line, 'positive', {})).toBe(true)
  })

  it('lets the news out after the message of a break, the hold going on', () => {
    let line = setHolding(EMPTY_LINE, true, summary)
    line = say(line, 'Task done')
    line = say(line, 'Focus ended: 25 min', 'positive', { ending: true })
    expect(line.current?.message).toBe('Focus ended: 25 min')
    expect(line.waiting.map((item) => item.message)).toEqual(['While: Task done'])
    expect(line.holding).toBe(true)
    expect(line.breaks).toBe(1)
    // A break with nothing held still counts, and adds nothing to the line.
    line = say(dismissFrom(line, line.current?.id ?? -1), 'Focus ended', 'positive', {
      ending: true,
    })
    expect(line.breaks).toBe(2)
    expect(line.waiting).toEqual([])
  })

  it('shows the summary at once when the line is quiet', () => {
    let line = setHolding(EMPTY_LINE, true, summary)
    line = say(line, 'Exported')
    line = setHolding(line, false, summary)
    expect(line.current?.message).toBe('While: Exported')
    expect(line.current?.details).toBeUndefined()
  })
})
