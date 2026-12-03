import { describe, expect, it } from 'vitest'
import {
  canRedo,
  canUndo,
  pushHistory,
  redo,
  replacePresent,
  startHistory,
  undo,
} from './roadmap-history'

describe('undo and redo', () => {
  it('goes back and forth through the states, and a new step forgets redo', () => {
    let history = startHistory('a')
    expect(canUndo(history)).toBe(false)
    expect(undo(history)).toBe(history)
    expect(redo(history)).toBe(history)
    history = pushHistory(history, 'b')
    history = pushHistory(history, 'c')
    expect(history.present).toBe('c')
    history = undo(history)
    expect(history.present).toBe('b')
    expect(canRedo(history)).toBe(true)
    history = undo(history)
    expect(history.present).toBe('a')
    history = redo(history)
    expect(history.present).toBe('b')
    history = pushHistory(history, 'd')
    expect(canRedo(history)).toBe(false)
    expect(history.past).toEqual(['a', 'b'])
  })

  it('ignores a step that changes nothing and keeps a bounded past', () => {
    const history = startHistory(1)
    expect(pushHistory(history, 1)).toBe(history)
    let long = history
    for (let value = 2; value <= 10; value++) long = pushHistory(long, value, 3)
    expect(long.past).toEqual([7, 8, 9])
    expect(long.present).toBe(10)
  })

  it('replaces the present as part of the last step', () => {
    let history = pushHistory(startHistory('a'), 'b')
    history = replacePresent(history, 'bc')
    expect(history.present).toBe('bc')
    expect(undo(history).present).toBe('a')
    expect(replacePresent(history, 'bc')).toBe(history)
  })
})
