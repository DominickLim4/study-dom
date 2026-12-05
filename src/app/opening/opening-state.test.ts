import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { GUIDES_KEY } from '@/app/guides/guides'
import { finishOpening, loadOpening, OPENING_KEY, shouldShowOpening } from './opening-state'

describe('the opening', () => {
  it('plays only when the device asked for it and the guides are on', () => {
    expect(shouldShowOpening('pending', true)).toBe(true)
    expect(shouldShowOpening('pending', false)).toBe(false)
    expect(shouldShowOpening('done', true)).toBe(false)
    expect(shouldShowOpening(undefined, true)).toBe(false)
  })

  it('shows after a vault is created, and never again once it has ended', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadOpening(local)).toBe(false)
    await local.set(OPENING_KEY, 'pending')
    expect(await loadOpening(local)).toBe(true)
    await finishOpening(local)
    expect(await local.get(OPENING_KEY)).toBe('done')
    expect(await loadOpening(local)).toBe(false)
  })

  it('waits on the guides: with them off it does not play, and stays pending', async () => {
    const { local } = createMemoryPlatform()
    await local.set(OPENING_KEY, 'pending')
    await local.set(GUIDES_KEY, 'off')
    expect(await loadOpening(local)).toBe(false)
    expect(await local.get(OPENING_KEY)).toBe('pending')
    await local.delete(GUIDES_KEY)
    expect(await loadOpening(local)).toBe(true)
  })

  it('plays nothing on a device that does not answer, and ends quietly on one that cannot save', async () => {
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.reject(new Error('unavailable')),
      delete: () => Promise.resolve(),
    }
    expect(await loadOpening(broken)).toBe(false)
    await expect(finishOpening(broken)).resolves.toBeUndefined()
  })
})
