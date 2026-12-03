import { describe, expect, it } from 'vitest'
import { clearSessionDraft, sessionDraft, setSessionDraft } from './drafts'

describe('session drafts', () => {
  it('keeps a value per key until it is cleared', () => {
    expect(sessionDraft('a')).toBeUndefined()
    setSessionDraft('a', { title: 'Grafos' })
    setSessionDraft('b', 1)
    expect(sessionDraft('a')).toEqual({ title: 'Grafos' })
    clearSessionDraft('a')
    expect(sessionDraft('a')).toBeUndefined()
    expect(sessionDraft('b')).toBe(1)
  })
})
