import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { TOURS_SEEN_KEY, clearSeen, loadSeen, markSeen, withSeen } from './seen'

describe('the areas seen', () => {
  it('start empty and grow as guides end, once per area', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadSeen(local)).toEqual([])
    expect(await markSeen(local, 'home')).toEqual(['home'])
    expect(await markSeen(local, 'tracks')).toEqual(['home', 'tracks'])
    expect(await markSeen(local, 'home')).toEqual(['home', 'tracks'])
    expect(await local.get(TOURS_SEEN_KEY)).toEqual(['home', 'tracks'])
  })

  it('keep what another tab added', async () => {
    const { local } = createMemoryPlatform()
    await local.set(TOURS_SEEN_KEY, ['notes'])
    expect(await markSeen(local, 'home')).toEqual(['notes', 'home'])
  })

  it('are forgotten all at once', async () => {
    const { local } = createMemoryPlatform()
    await markSeen(local, 'home')
    await clearSeen(local)
    expect(await loadSeen(local)).toEqual([])
  })

  it('read anything else as none, and a device that does not answer as none', async () => {
    const { local } = createMemoryPlatform()
    await local.set(TOURS_SEEN_KEY, 'home')
    expect(await loadSeen(local)).toEqual([])
    await local.set(TOURS_SEEN_KEY, ['home', 3, null, 'home', 'blog'])
    expect(await loadSeen(local)).toEqual(['home', 'blog'])
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadSeen(broken)).toEqual([])
  })

  it('add an area to a list without changing the list given', () => {
    const list = ['home']
    expect(withSeen(list, 'blog')).toEqual(['home', 'blog'])
    expect(withSeen(list, 'home')).toEqual(['home'])
    expect(list).toEqual(['home'])
  })
})
