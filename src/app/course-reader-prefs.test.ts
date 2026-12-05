import { describe, expect, it } from 'vitest'
import type { LocalStore } from '@/platform/types'
import { createReaderPrefs } from './course-reader-prefs'

/** A device store whose answers wait until `release` is called, recording what was saved. */
function slowStore(initial: unknown) {
  const saved: unknown[] = []
  const waiting: (() => void)[] = []
  const later = <T>(value: T) =>
    new Promise<T>((resolve) => {
      waiting.push(() => {
        resolve(value)
      })
    })
  const local: LocalStore = {
    get: <T>() => later<T | undefined>(initial as T),
    set: (_key, value) => {
      saved.push(value)
      return later(undefined)
    },
    delete: () => Promise.resolve(),
  }
  const release = async () => {
    while (waiting.length > 0) {
      waiting.shift()?.()
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  return { local, saved, release }
}

describe('the course screen’s device preferences', () => {
  it('are unknown until the device answers, then read back what it held', async () => {
    const { local, release } = slowStore({ collapsed: true, width: 'wide', modules: {} })
    const prefs = createReaderPrefs(local)
    expect(prefs.getSnapshot()).toBeNull()
    await release()
    expect(prefs.getSnapshot()).toEqual({ collapsed: true, width: 'wide', modules: {} })
  })

  it('show a change only once it is saved, in the order the changes were made', async () => {
    const saved: unknown[] = []
    const local = {
      get: () => Promise.resolve(undefined),
      set: (_key: string, value: unknown) => {
        saved.push(value)
        // The device takes a moment to save.
        return new Promise<void>((resolve) => setTimeout(resolve, 5))
      },
      delete: () => Promise.resolve(),
    } as unknown as LocalStore
    const prefs = createReaderPrefs(local)
    let heard = 0
    prefs.subscribe(() => {
      heard++
    })
    const folding = prefs.setCollapsed(true)
    const widening = prefs.setWidth('wide')
    const opening = prefs.setModuleOpen('courses/grafos', 'buscas', true)
    await new Promise((resolve) => setTimeout(resolve, 1))
    // Saving, not shown yet.
    expect(saved).toHaveLength(1)
    expect(prefs.getSnapshot()?.collapsed).toBe(false)
    await Promise.all([folding, widening, opening])
    expect(saved).toEqual([
      { collapsed: true, width: 'comfortable', modules: {} },
      { collapsed: true, width: 'wide', modules: {} },
      { collapsed: true, width: 'wide', modules: { 'courses/grafos': { buscas: true } } },
    ])
    expect(prefs.getSnapshot()).toEqual(saved.at(-1))
    // Read once, then each change.
    expect(heard).toBe(4)
    // The same value again is not saved again.
    await prefs.setCollapsed(true)
    expect(saved).toHaveLength(3)
  })
})
