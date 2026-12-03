import { describe, expect, it } from 'vitest'
import { DEFAULT_ATTENTION } from '@/features/attention/prefs'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { createAttentionState, loadAttentionPrefs } from './attention-state'

describe('the attention preferences on the device', () => {
  it('reads the defaults until something is saved, and applies only once saved', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadAttentionPrefs(local)).toEqual(DEFAULT_ATTENTION)
    const state = createAttentionState(local, DEFAULT_ATTENTION)
    let calls = 0
    state.subscribe(() => {
      calls++
    })
    const saving = state.update({ shown: true, on: true })
    expect(state.getSnapshot().on).toBe(false)
    expect(await saving).toBe(true)
    expect(state.getSnapshot()).toMatchObject({ shown: true, on: true })
    expect(calls).toBe(1)
    expect(await loadAttentionPrefs(local)).toMatchObject({ shown: true, on: true })
    // Two quick changes end at the last, each on top of the one before.
    void state.update({ on: false })
    await state.update({ nudge: true })
    expect(state.getSnapshot()).toMatchObject({ on: false, nudge: true, shown: true })
  })

  it('still applies when the device cannot save, and reads defaults when it cannot read', async () => {
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('no')),
      set: () => Promise.reject(new Error('no')),
      delete: () => Promise.resolve(),
    }
    expect(await loadAttentionPrefs(broken)).toEqual(DEFAULT_ATTENTION)
    const state = createAttentionState(broken, DEFAULT_ATTENTION)
    expect(await state.update({ shown: true })).toBe(false)
    expect(state.getSnapshot().shown).toBe(true)
  })
})
