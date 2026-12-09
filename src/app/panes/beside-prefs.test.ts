import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { BESIDE_KEY, DEFAULT_BESIDE, createBesideStore, parseBeside } from './beside-prefs'

describe('notes beside, on the device', () => {
  it('reads stored prefs field by field, falling back to the default', () => {
    expect(parseBeside(undefined)).toEqual(DEFAULT_BESIDE)
    expect(parseBeside({ v: 2, side: 'left', share: 40 })).toEqual(DEFAULT_BESIDE)
    // Stored by v0.27.0, before the columns could fold: both shown.
    expect(parseBeside({ v: 1, side: 'left', share: 40 })).toEqual({
      side: 'left',
      share: 40,
      topics: true,
      tree: true,
    })
    expect(parseBeside({ v: 1, side: 'up', share: 90 })).toEqual(DEFAULT_BESIDE)
    expect(
      parseBeside({ v: 1, side: 'left', share: Number.NaN, topics: 'no', tree: false }),
    ).toEqual({ side: 'left', share: DEFAULT_BESIDE.share, topics: true, tree: false })
  })

  it('remembers the side and the width for the next start', async () => {
    const { local } = createMemoryPlatform()
    const store = createBesideStore(local)
    store.set({ side: 'left' })
    store.set({ share: 60 })
    store.set({ share: 99 })
    expect(store.getSnapshot()).toEqual({ side: 'left', share: 75, topics: true, tree: true })
    expect(await local.get(BESIDE_KEY)).toEqual({
      v: 1,
      side: 'left',
      share: 75,
      topics: true,
      tree: true,
    })
    store.set({ share: 60 })
    // Each column folds on its own.
    store.set({ topics: false })
    store.set({ tree: false })
    store.set({ tree: true })
    const again = createBesideStore(local)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(again.getSnapshot()).toEqual({ side: 'left', share: 60, topics: false, tree: true })
  })
})
