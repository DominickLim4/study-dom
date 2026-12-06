import { describe, expect, it } from 'vitest'
import type { LocalStore } from '@/platform/types'
import { REVIEW_MIX_KEY, createDeviceValue, studySessionKey } from './device-store'

// A value kept on this device (never in the vault): read once, then saved and only then changed.

function local(initial: Record<string, unknown> = {}, failing = false): LocalStore {
  const values = new Map(Object.entries(initial))
  return {
    get: <T>(key: string) =>
      failing ? Promise.reject(new Error('no store')) : Promise.resolve(values.get(key) as T),
    set: (key, value) => {
      if (failing) return Promise.reject(new Error('no store'))
      values.set(key, value)
      return Promise.resolve()
    },
    delete: (key) => {
      values.delete(key)
      return Promise.resolve()
    },
  }
}

const asFlag = (value: unknown) => value === true

describe('createDeviceValue', () => {
  it('reads what was stored, through its check, and is null until then', async () => {
    const store = createDeviceValue(local({ [REVIEW_MIX_KEY]: true }), REVIEW_MIX_KEY, asFlag)
    expect(store.getSnapshot()).toBeNull()
    await store.ready
    expect(store.getSnapshot()).toBe(true)
  })

  it('reads anything unreadable as its check says (off, for a flag)', async () => {
    const odd = createDeviceValue(local({ [REVIEW_MIX_KEY]: 'sim' }), REVIEW_MIX_KEY, asFlag)
    await odd.ready
    expect(odd.getSnapshot()).toBe(false)
    const broken = createDeviceValue(local({}, true), REVIEW_MIX_KEY, asFlag)
    await broken.ready
    expect(broken.getSnapshot()).toBe(false)
  })

  it('changes at once, tells its listeners and saves', async () => {
    const device = local()
    const store = createDeviceValue(device, REVIEW_MIX_KEY, asFlag)
    await store.ready
    let heard = 0
    store.subscribe(() => {
      heard++
    })
    await store.set(true)
    expect(store.getSnapshot()).toBe(true)
    expect(heard).toBe(1)
    expect(await device.get(REVIEW_MIX_KEY)).toBe(true)
  })

  it('shows a change only once it is saved, so a reload brings back what the screen showed', async () => {
    const device = local()
    const saves: (() => void)[] = []
    const slow: LocalStore = {
      ...device,
      set: (key, value) =>
        new Promise<void>((resolve) => {
          saves.push(() => {
            void device.set(key, value).then(resolve)
          })
        }),
    }
    const store = createDeviceValue(slow, REVIEW_MIX_KEY, asFlag)
    await store.ready
    let heard = 0
    store.subscribe(() => {
      heard++
    })
    const saving = store.set(true)
    // Still saving: a reload now would read "off", and so does the screen.
    expect(store.getSnapshot()).toBe(false)
    expect(heard).toBe(0)
    for (const save of saves) save()
    await saving
    expect(store.getSnapshot()).toBe(true)
    expect(heard).toBe(1)
  })

  it('ends overlapping changes at the last one asked for', async () => {
    const device = local()
    const saves: (() => void)[] = []
    const slow: LocalStore = {
      ...device,
      set: (key, value) =>
        new Promise<void>((resolve) => {
          saves.push(() => {
            void device.set(key, value).then(resolve)
          })
        }),
    }
    const store = createDeviceValue(slow, REVIEW_MIX_KEY, asFlag)
    await store.ready
    const first = store.set(true)
    const second = store.set(false)
    for (const save of saves) save()
    await Promise.all([first, second])
    expect(store.getSnapshot()).toBe(false)
    expect(await device.get(REVIEW_MIX_KEY)).toBe(false)
  })

  it('keeps a change asked for before the stored value was read', async () => {
    const reads: ((stored: unknown) => void)[] = []
    const device = local()
    const late: LocalStore = {
      ...device,
      get: <T>() =>
        new Promise<T>((resolve) => {
          reads.push((stored) => {
            resolve(stored as T)
          })
        }),
    }
    const store = createDeviceValue(late, REVIEW_MIX_KEY, asFlag)
    await store.set(true)
    for (const read of reads) read(false)
    await store.ready
    expect(store.getSnapshot()).toBe(true)
  })

  it('forgets the stored value when set to null', async () => {
    const key = studySessionKey('v1')
    const device = local({ [key]: { any: 1 } })
    const store = createDeviceValue(device, key, (value) => (value === undefined ? null : value))
    await store.ready
    await store.set(null)
    expect(store.getSnapshot()).toBeNull()
    expect(await device.get(key)).toBeUndefined()
  })

  it('keys the study session by vault', () => {
    expect(studySessionKey('01ABC')).toBe('study-session:01ABC')
  })
})
