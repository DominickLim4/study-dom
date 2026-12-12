import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPressWatch } from './press'

function pointer(type: string, init: { isPrimary?: boolean; button?: number } = {}): Event {
  return Object.assign(new Event(type), {
    isPrimary: init.isPrimary ?? true,
    button: init.button ?? 0,
  })
}

describe('createPressWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is pressed from a primary press until its click, and tells of the end after it', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    const released = vi.fn()
    watch.onRelease(released)
    target.dispatchEvent(pointer('pointerdown'))
    expect(watch.pressed()).toBe(true)
    target.dispatchEvent(pointer('pointerup'))
    // Released, but the click has yet to come: still pressed.
    expect(watch.pressed()).toBe(true)
    target.dispatchEvent(new Event('click'))
    expect(watch.pressed()).toBe(false)
    // Not while the click is being handled: in a task of its own.
    expect(released).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(released).toHaveBeenCalledTimes(1)
  })

  it('ends after the release when no click follows it', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    const released = vi.fn()
    watch.onRelease(released)
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(pointer('pointerup'))
    vi.runAllTimers()
    expect(watch.pressed()).toBe(false)
    expect(released).toHaveBeenCalledTimes(1)
  })

  it('ends when the press is cancelled or the window loses the focus', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(pointer('pointercancel'))
    expect(watch.pressed()).toBe(false)
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(new Event('blur'))
    expect(watch.pressed()).toBe(false)
  })

  it('ends when a drag starts: no release and no click may follow it', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    const released = vi.fn()
    watch.onRelease(released)
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(new Event('dragstart'))
    expect(watch.pressed()).toBe(false)
    vi.runAllTimers()
    expect(released).toHaveBeenCalledTimes(1)
  })

  it('stays pressed when an element in the page loses the focus', () => {
    const target = new EventTarget()
    const element = new EventTarget()
    const watch = createPressWatch(target)
    target.dispatchEvent(pointer('pointerdown'))
    // An element's blur, as the window's capture listeners see it: its target is the element.
    const blur = new Event('blur')
    Object.defineProperty(blur, 'target', { value: element })
    target.dispatchEvent(blur)
    expect(watch.pressed()).toBe(true)
  })

  it('a new press before the end is told keeps it pressed', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(pointer('pointerup'))
    target.dispatchEvent(pointer('pointerdown'))
    vi.runAllTimers()
    expect(watch.pressed()).toBe(true)
  })

  it('ignores other buttons, secondary pointers and a click with no press', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    const released = vi.fn()
    watch.onRelease(released)
    target.dispatchEvent(pointer('pointerdown', { button: 2 }))
    target.dispatchEvent(pointer('pointerdown', { isPrimary: false }))
    expect(watch.pressed()).toBe(false)
    target.dispatchEvent(new Event('click'))
    vi.runAllTimers()
    expect(released).not.toHaveBeenCalled()
  })

  it('stops telling a listener that left', () => {
    const target = new EventTarget()
    const watch = createPressWatch(target)
    const released = vi.fn()
    const stop = watch.onRelease(released)
    stop()
    target.dispatchEvent(pointer('pointerdown'))
    target.dispatchEvent(new Event('click'))
    vi.runAllTimers()
    expect(released).not.toHaveBeenCalled()
  })
})
