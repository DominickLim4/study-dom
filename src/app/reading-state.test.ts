import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_READING, READING_KEY, type ReadingPrefs } from '@/features/settings/reading'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { loadDevicePreferences } from './preferences'
import {
  applyReadingToDocument,
  createReadingState,
  loadReadingPrefs,
  type SystemMotionQuery,
} from './reading-state'

function systemQuery(matches: boolean) {
  const listeners = new Set<() => void>()
  const query = {
    matches,
    addEventListener: (_type: 'change', listener: () => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_type: 'change', listener: () => void) => {
      listeners.delete(listener)
    },
  } satisfies SystemMotionQuery
  return {
    query,
    listeners,
    change(next: boolean) {
      query.matches = next
      for (const listener of [...listeners]) listener()
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('reading state', () => {
  it('reads the stored choices, and the defaults when there are none or they cannot be read', async () => {
    const { local } = createMemoryPlatform()
    expect(await loadReadingPrefs(local)).toEqual(DEFAULT_READING)
    await local.set(READING_KEY, { textScale: 120, spacing: 'more' })
    expect(await loadReadingPrefs(local)).toEqual({
      ...DEFAULT_READING,
      textScale: 120,
      spacing: 'more',
    })
    expect((await loadDevicePreferences(local)).reading.textScale).toBe(120)
    const broken: LocalStore = {
      get: () => Promise.reject(new Error('no store')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    }
    expect(await loadReadingPrefs(broken)).toEqual(DEFAULT_READING)
  })

  it('applies at once, then saves before applying a change, and notifies', async () => {
    const { local } = createMemoryPlatform()
    const applied: [ReadingPrefs, boolean][] = []
    const system = systemQuery(false)
    const state = createReadingState(local, DEFAULT_READING, system.query, (prefs, reduced) => {
      applied.push([prefs, reduced])
    })
    expect(applied).toEqual([[DEFAULT_READING, false]])
    let notified = 0
    const unsubscribe = state.subscribe(() => {
      notified++
    })

    expect(await state.update({ motion: 'reduce', textScale: 150 })).toBe(true)
    expect(state.getSnapshot()).toEqual({
      prefs: { ...DEFAULT_READING, motion: 'reduce', textScale: 150 },
      reduced: true,
      systemReduced: false,
    })
    expect(await local.get(READING_KEY)).toEqual(state.getSnapshot().prefs)
    expect(notified).toBe(1)

    // Following the system again: the system's change reaches the page.
    await state.update({ motion: 'system' })
    system.change(true)
    expect(state.getSnapshot().reduced).toBe(true)
    expect(state.getSnapshot().systemReduced).toBe(true)
    expect(applied.at(-1)).toEqual([state.getSnapshot().prefs, true])
    expect(notified).toBe(3)

    unsubscribe()
    state.dispose()
    expect(system.listeners.size).toBe(0)
  })

  it('applies a choice it could not save, for this session, and says so', async () => {
    const failing: LocalStore = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new Error('quota')),
      delete: () => Promise.resolve(),
    }
    const state = createReadingState(failing, DEFAULT_READING, null, () => undefined)
    expect(await state.update({ contrast: true })).toBe(false)
    expect(state.getSnapshot().prefs.contrast).toBe(true)
  })

  it('ends overlapping changes at the last one, each on top of the one before', async () => {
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
    const state = createReadingState(slow, DEFAULT_READING, null, () => undefined)
    const first = state.update({ textScale: 110 })
    const second = state.update({ spacing: 'max' })
    for (const save of saves) save()
    await Promise.all([first, second])
    expect(state.getSnapshot().prefs).toEqual({
      ...DEFAULT_READING,
      textScale: 110,
      spacing: 'max',
    })
  })

  it('writes the choices on <html> and takes them away at the defaults', () => {
    const attributes = new Map<string, string>()
    const properties = new Map<string, string>()
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (name: string, value: string) => attributes.set(name, value),
        removeAttribute: (name: string) => attributes.delete(name),
        style: {
          setProperty: (name: string, value: string) => properties.set(name, value),
          removeProperty: (name: string) => properties.delete(name),
        },
      },
    })
    applyReadingToDocument(
      { ...DEFAULT_READING, textScale: 130, spacing: 'max', contrast: true },
      false,
    )
    expect(Object.fromEntries(attributes)).toEqual({
      'data-text-size': '130',
      'data-spacing': 'max',
      'data-motion': 'full',
      'data-contrast': 'more',
    })
    expect(properties.get('--text-scale')).toBe('1.3')
    applyReadingToDocument(DEFAULT_READING, true)
    expect(Object.fromEntries(attributes)).toEqual({ 'data-motion': 'reduce' })
    expect(properties.size).toBe(0)
  })
})
