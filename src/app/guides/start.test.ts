import { describe, expect, it } from 'vitest'
import { mayStart, screenFree, type StartFacts } from './start'

const ready: StartFacts = {
  guidesOn: true,
  openingShown: false,
  seen: ['home'],
  area: 'tracks',
  running: false,
}

describe('a guide starts by itself', () => {
  it('on the first visit to an area, with guides on and nothing else going on', () => {
    expect(mayStart(ready)).toBe(true)
  })

  it('not with guides off, or before the switch was read', () => {
    expect(mayStart({ ...ready, guidesOn: false })).toBe(false)
    expect(mayStart({ ...ready, guidesOn: null })).toBe(false)
  })

  it('not while the opening is on screen', () => {
    expect(mayStart({ ...ready, openingShown: true })).toBe(false)
  })

  it('not on an area already seen, or before the list was read', () => {
    expect(mayStart({ ...ready, area: 'home' })).toBe(false)
    expect(mayStart({ ...ready, seen: null })).toBe(false)
  })

  it('not on a screen that is not an area’s own, nor over another guide', () => {
    expect(mayStart({ ...ready, area: null })).toBe(false)
    expect(mayStart({ ...ready, running: true })).toBe(false)
  })

  it('not over another dialog or menu, nor while someone types', () => {
    expect(screenFree({ overlay: false, typing: false })).toBe(true)
    expect(screenFree({ overlay: true, typing: false })).toBe(false)
    expect(screenFree({ overlay: false, typing: true })).toBe(false)
  })
})
