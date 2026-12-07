import { describe, expect, it } from 'vitest'
import { trackIndexChanges } from './changes'
import type { IndexEvent, IndexStatus } from './types'

const event = (changed: string[], phase: IndexStatus['phase']): IndexEvent => ({
  changed,
  status: { phase, indexed: 0, total: 0 },
})

describe('trackIndexChanges: which events can change what the index answers', () => {
  it('counts an event that names paths, or everything', () => {
    const changes = trackIndexChanges()
    expect(changes(event(['notes/a.md'], 'ready'))).toBe(true)
    expect(changes(event([''], 'ready'))).toBe(true)
    expect(changes(event([''], 'error'))).toBe(true)
  })

  it('ignores the progress of a scan and an error that names nothing', () => {
    const changes = trackIndexChanges()
    expect(changes(event([], 'scanning'))).toBe(false)
    expect(changes(event([], 'scanning'))).toBe(false)
    expect(changes(event([], 'error'))).toBe(false)
  })

  it('counts the index turning ready again, once', () => {
    const changes = trackIndexChanges()
    expect(changes(event([], 'scanning'))).toBe(false)
    expect(changes(event([], 'ready'))).toBe(true)
    expect(changes(event([], 'ready'))).toBe(false)
    expect(changes(event([], 'error'))).toBe(false)
    expect(changes(event([], 'ready'))).toBe(true)
  })

  it('does not count a ready event that names nothing as the first event seen', () => {
    // Whoever subscribes reads once when it starts; a phase it never saw change is no news.
    expect(trackIndexChanges()(event([], 'ready'))).toBe(false)
  })
})
