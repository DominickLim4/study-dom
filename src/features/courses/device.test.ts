import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import {
  PRETEST_KEY,
  READER_PREFS_KEY,
  createPretestStore,
  createReaderPrefs,
  pretestSeenKey,
} from './device'

// What Cursos keeps on this device, under the keys and in the shapes the app has always used, so a
// device keeps its course screen and its step before a lesson as the person left them.

const VAULT = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const OTHER = '01JE5Z1AXRQ2N4V6B8D0F2H4K7'

async function settled<T>(read: () => T | null): Promise<T> {
  for (let tries = 0; tries < 50; tries++) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  throw new Error('the store never answered')
}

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

describe('the keys of Cursos on the device', () => {
  it('are the ones the app has always used', () => {
    expect(READER_PREFS_KEY).toBe('course-reader')
    expect(PRETEST_KEY).toBe('lesson-pretest')
    expect(pretestSeenKey(VAULT)).toBe(`lesson-pretest-seen:${VAULT}`)
  })
})

describe('the course screen’s device preferences', () => {
  it('read what a device already holds under "course-reader"', async () => {
    const { local } = createMemoryPlatform()
    await local.set('course-reader', {
      collapsed: true,
      width: 'wide',
      modules: { 'courses/grafos': { buscas: true } },
    })
    const prefs = createReaderPrefs(local)
    expect(await settled(prefs.getSnapshot)).toEqual({
      collapsed: true,
      width: 'wide',
      modules: { 'courses/grafos': { buscas: true } },
    })
  })

  it('write each change there, in the same shape', async () => {
    const { local } = createMemoryPlatform()
    const prefs = createReaderPrefs(local)
    await settled(prefs.getSnapshot)
    await prefs.setWidth('wide')
    await prefs.setModuleOpen('courses/grafos', 'buscas', true)
    expect(await local.get('course-reader')).toEqual({
      collapsed: false,
      width: 'wide',
      modules: { 'courses/grafos': { buscas: true } },
    })
    await prefs.renameModule('courses/grafos', 'buscas', 'caminhos')
    expect(await local.get('course-reader')).toEqual({
      collapsed: false,
      width: 'wide',
      modules: { 'courses/grafos': { caminhos: true } },
    })
  })

  it('are unknown until the device answers, then read back what it held', async () => {
    const { local, release } = slowStore({ collapsed: true, width: 'wide', modules: {} })
    const prefs = createReaderPrefs(local)
    expect(prefs.getSnapshot()).toBeNull()
    await release()
    expect(prefs.getSnapshot()).toEqual({ collapsed: true, width: 'wide', modules: {} })
  })

  it('are the defaults when the device cannot be read', async () => {
    const local = {
      get: () => Promise.reject(new Error('refused')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    } as unknown as LocalStore
    const prefs = createReaderPrefs(local)
    expect(await settled(prefs.getSnapshot)).toEqual({
      collapsed: false,
      width: 'comfortable',
      modules: {},
    })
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

  it('still show a change the device refused to save, for this page', async () => {
    const local = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new Error('full')),
      delete: () => Promise.resolve(),
    } as unknown as LocalStore
    const prefs = createReaderPrefs(local)
    await prefs.setCollapsed(true)
    expect(prefs.getSnapshot()?.collapsed).toBe(true)
  })
})

describe('the step before a lesson, on the device', () => {
  it('reads what a device already holds: the switch, and the lessons seen in this vault', async () => {
    const { local } = createMemoryPlatform()
    await local.set('lesson-pretest', { v: 1, enabled: false })
    await local.set(`lesson-pretest-seen:${VAULT}`, {
      v: 1,
      lessons: ['id:L1', 'path:courses/a/01.md'],
    })
    const store = createPretestStore(local, VAULT)
    expect(await settled(store.getSnapshot)).toEqual({
      enabled: false,
      seen: ['id:L1', 'path:courses/a/01.md'],
    })
  })

  it('starts on with nothing seen, and keeps what changes for the next opening', async () => {
    const { local } = createMemoryPlatform()
    const store = createPretestStore(local, VAULT)
    expect(store.getSnapshot()).toBeNull()
    expect(await settled(store.getSnapshot)).toEqual({ enabled: true, seen: [] })

    await store.markSeen('id:L1')
    await store.setEnabled(false)
    expect(store.getSnapshot()).toEqual({ enabled: false, seen: ['id:L1'] })
    expect(await local.get('lesson-pretest')).toEqual({ v: 1, enabled: false })
    expect(await local.get(`lesson-pretest-seen:${VAULT}`)).toEqual({ v: 1, lessons: ['id:L1'] })

    const again = createPretestStore(local, VAULT)
    expect(await settled(again.getSnapshot)).toEqual({ enabled: false, seen: ['id:L1'] })
  })

  it('keeps the lessons seen per vault and the switch for the whole device', async () => {
    const { local } = createMemoryPlatform()
    const first = createPretestStore(local, VAULT)
    await settled(first.getSnapshot)
    await first.markSeen('id:L1')
    await first.setEnabled(false)
    const other = createPretestStore(local, OTHER)
    expect(await settled(other.getSnapshot)).toEqual({ enabled: false, seen: [] })
  })

  it('tells its listeners after each change, and nobody when nothing changes', async () => {
    const { local } = createMemoryPlatform()
    const store = createPretestStore(local, VAULT)
    let calls = 0
    store.subscribe(() => {
      calls++
    })
    await settled(store.getSnapshot)
    const afterLoad = calls
    await store.markSeen('id:L1')
    expect(calls).toBe(afterLoad + 1)
    await store.markSeen('id:L1')
    expect(calls).toBe(afterLoad + 1)
  })

  it('starts on with nothing seen when the device cannot be read', async () => {
    const local = {
      get: () => Promise.reject(new Error('refused')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    } as unknown as LocalStore
    const store = createPretestStore(local, VAULT)
    expect(await settled(store.getSnapshot)).toEqual({ enabled: true, seen: [] })
  })
})
