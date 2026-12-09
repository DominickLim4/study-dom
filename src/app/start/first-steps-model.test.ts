import { describe, expect, it } from 'vitest'
import { firstStepsShown, visibleSteps } from './first-steps-model'

describe('firstStepsShown', () => {
  const none = { note: false, deck: false, review: false }

  it('shows the steps only while the device says they are pending', () => {
    expect(firstStepsShown('pending', none)).toBe(true)
    expect(firstStepsShown('dismissed', none)).toBe(false)
    expect(firstStepsShown(undefined, none)).toBe(false)
    expect(firstStepsShown('done', none)).toBe(false)
  })

  it('keeps them while the index has not said what is done yet', () => {
    expect(firstStepsShown('pending', null)).toBe(true)
  })

  it('keeps them while some step is left', () => {
    expect(firstStepsShown('pending', { note: true, deck: true, review: false })).toBe(true)
  })

  it('takes them away once every step happened', () => {
    expect(firstStepsShown('pending', { note: true, deck: true, review: true })).toBe(false)
  })
})

describe('first steps of hidden areas', () => {
  const none = { note: false, deck: false, review: false }

  it('leaves out the step of an area hidden from the navigation', () => {
    expect(visibleSteps(new Set())).toEqual(['note', 'deck', 'review'])
    expect(visibleSteps(new Set(['decks']))).toEqual(['note', 'review'])
    expect(visibleSteps(new Set(['notes', 'review', 'blog']))).toEqual(['deck'])
  })

  it('does not wait for a hidden step: the others done, they go', () => {
    const hidden = new Set(['decks'])
    expect(firstStepsShown('pending', { ...none, note: true }, hidden)).toBe(true)
    expect(firstStepsShown('pending', { note: true, deck: false, review: true }, hidden)).toBe(
      false,
    )
  })

  it('shows nothing when every step is of a hidden area', () => {
    expect(firstStepsShown('pending', null, new Set(['notes', 'decks', 'review']))).toBe(false)
  })
})
