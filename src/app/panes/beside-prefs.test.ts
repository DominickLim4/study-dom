import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { BESIDE_KEY, DEFAULT_BESIDE, createBesideStore, parseBeside } from './beside-prefs'

describe('notes beside, on the device', () => {
  it('reads stored prefs field by field, falling back to the default', () => {
    expect(parseBeside(undefined)).toEqual(DEFAULT_BESIDE)
    expect(parseBeside({ v: 2, side: 'left', share: 40 })).toEqual(DEFAULT_BESIDE)
    expect(parseBeside({ v: 1, side: 'left', share: 40 })).toEqual({ side: 'left', share: 40 })
    expect(parseBeside({ v: 1, side: 'up', share: 90 })).toEqual(DEFAULT_BESIDE)
    expect(parseBeside({ v: 1, side: 'left', share: Number.NaN })).toEqual({
      side: 'left',
      share: DEFAULT_BESIDE.share,
    })
  })

  it('remembers the side and the width for the next start', async () => {
    const { local } = createMemoryPlatform()
    const store = createBesideStore(local)
    store.set({ side: 'left' })
    store.set({ share: 60 })
    store.set({ share: 99 })
    expect(store.getSnapshot()).toEqual({ side: 'left', share: 75 })
    expect(await local.get(BESIDE_KEY)).toEqual({ v: 1, side: 'left', share: 75 })
    store.set({ share: 60 })
    const again = createBesideStore(local)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(again.getSnapshot()).toEqual({ side: 'left', share: 60 })
  })
})
