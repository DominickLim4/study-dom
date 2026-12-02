import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import {
  DEFAULT_NOTE_FACES,
  NOTE_FACES_KEY,
  createNoteFacesState,
  loadNoteFaces,
  parseNoteFaces,
  type NoteFaces,
} from './note-faces'

describe('the default faces of notes on the device', () => {
  it('starts with Jost for titles and for text', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadNoteFaces(local)).toEqual({ title: 'jost', text: 'jost' })
  })

  it('keeps a pair the device chose under the earlier default', async () => {
    const { local } = createMemoryPlatform()
    await local.set(NOTE_FACES_KEY, { title: 'bodoni', text: 'jost' })
    expect(await loadNoteFaces(local)).toEqual({ title: 'bodoni', text: 'jost' })
  })

  it('falls back part by part from what it cannot read', () => {
    expect(parseNoteFaces({ title: 'fraunces', text: 'comic' })).toEqual({
      title: 'fraunces',
      text: 'jost',
    })
    expect(parseNoteFaces('newsreader')).toEqual(DEFAULT_NOTE_FACES)
    expect(parseNoteFaces(null)).toEqual(DEFAULT_NOTE_FACES)
  })

  it('applies a choice only once it is saved, so a reload brings back what was shown', async () => {
    const { local } = createMemoryPlatform()
    const saves: (() => void)[] = []
    const slow: LocalStore = {
      get: (key) => local.get(key),
      set: (key, value) =>
        new Promise<void>((resolve) => {
          saves.push(() => {
            void local.set(key, value).then(resolve)
          })
        }),
      delete: (key) => local.delete(key),
    }
    const applied: NoteFaces[] = []
    const state = createNoteFacesState(slow, DEFAULT_NOTE_FACES, (faces) => applied.push(faces))
    let notified = 0
    state.subscribe(() => {
      notified++
    })

    const setting = state.set({ title: 'fraunces', text: 'jost' })
    expect(state.getSnapshot()).toEqual(DEFAULT_NOTE_FACES)
    saves.shift()?.()
    await setting

    expect(state.getSnapshot()).toEqual({ title: 'fraunces', text: 'jost' })
    expect(applied).toEqual([DEFAULT_NOTE_FACES, { title: 'fraunces', text: 'jost' }])
    expect(notified).toBe(1)
    expect(await local.get(NOTE_FACES_KEY)).toEqual({ title: 'fraunces', text: 'jost' })
  })

  it('ends at the last of overlapping choices, and still applies when the device refuses to save', async () => {
    const refusing: LocalStore = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new Error('quota')),
      delete: () => Promise.resolve(),
    }
    const state = createNoteFacesState(refusing, DEFAULT_NOTE_FACES, () => undefined)

    await Promise.all([
      state.set({ title: 'jost', text: 'jost' }),
      state.set({ title: 'bricolage', text: 'newsreader' }),
    ])

    expect(state.getSnapshot()).toEqual({ title: 'bricolage', text: 'newsreader' })
  })
})
