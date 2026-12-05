import { describe, expect, it } from 'vitest'
import { firstStepsShown } from './first-steps-model'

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
