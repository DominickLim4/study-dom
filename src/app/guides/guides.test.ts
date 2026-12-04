import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import {
  GUIDES_KEY,
  isOpeningShown,
  loadGuidesOn,
  setOpeningShown,
  subscribeOpening,
} from './guides'

describe('guides', () => {
  it('are on unless the device says off', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadGuidesOn(local)).toBe(true)
    await local.set(GUIDES_KEY, 'off')
    expect(await loadGuidesOn(local)).toBe(false)
    await local.set(GUIDES_KEY, 'on')
    expect(await loadGuidesOn(local)).toBe(true)
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadGuidesOn(broken)).toBe(true)
  })

  it('tell who listens when the opening appears and goes', () => {
    const seen: boolean[] = []
    const stop = subscribeOpening(() => seen.push(isOpeningShown()))
    setOpeningShown(true)
    setOpeningShown(true)
    setOpeningShown(false)
    stop()
    setOpeningShown(true)
    setOpeningShown(false)
    expect(seen).toEqual([true, false])
  })
})
