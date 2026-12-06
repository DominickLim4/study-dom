import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LocalStore } from '@/platform/types'
import {
  REVIEW_MIX_KEY,
  createDeviceDraft,
  createDeviceValue,
  studySessionKey,
} from './device-store'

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

// Typed text (a draft) is another matter: each key shows at once, and the store is written in the
// background, once the typing pauses. Waiting for the store at each key would lose the next ones.
describe('createDeviceDraft', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const KEY = 'day-close-draft:v1'
  const asText = (stored: unknown) => (typeof stored === 'string' ? stored : null)

  /** A store whose writes wait until released, counted. */
  function slowStore(initial: Record<string, unknown> = {}) {
    const device = local(initial)
    const pending: (() => void)[] = []
    let writes = 0
    const store: LocalStore = {
      ...device,
      set: (key, value) => {
        writes++
        return new Promise<void>((resolve) => {
          pending.push(() => {
            void device.set(key, value).then(resolve)
          })
        })
      },
    }
    return {
      store,
      device,
      writes: () => writes,
      release: () => {
        for (const write of pending.splice(0)) write()
      },
    }
  }

  it('shows each change at once, even while the store is slow to write', async () => {
    const { store } = slowStore()
    const draft = createDeviceDraft(store, KEY, asText, 300)
    await draft.ready
    let heard = 0
    draft.subscribe(() => {
      heard++
    })

    for (const text of ['R', 'Re', 'Ren', 'Rendeu bem.']) void draft.set(text)

    expect(draft.getSnapshot()).toBe('Rendeu bem.')
    expect(heard).toBe(4)
  })

  it('writes once the typing pauses, only the last text', async () => {
    vi.useFakeTimers()
    const { store, device, writes, release } = slowStore()
    const draft = createDeviceDraft(store, KEY, asText, 300)
    await draft.ready
    void draft.set('R')
    vi.advanceTimersByTime(200)
    void draft.set('Rendeu')
    vi.advanceTimersByTime(299)
    expect(writes()).toBe(0)

    vi.advanceTimersByTime(1)
    release()
    await vi.waitFor(async () => {
      expect(await device.get(KEY)).toBe('Rendeu')
    })
    expect(writes()).toBe(1)
  })

  it('flush writes what is waiting at once', async () => {
    vi.useFakeTimers()
    const device = local()
    const draft = createDeviceDraft(device, KEY, asText, 300)
    await draft.ready
    void draft.set('Rendeu bem.')

    await draft.flush()

    expect(await device.get(KEY)).toBe('Rendeu bem.')
  })

  it('forgets the stored text when set to null, and a write still waiting with it', async () => {
    vi.useFakeTimers()
    const device = local({ [KEY]: 'antes' })
    const draft = createDeviceDraft(device, KEY, asText, 300)
    await draft.ready
    expect(draft.getSnapshot()).toBe('antes')
    void draft.set('meio')

    await draft.set(null)
    vi.advanceTimersByTime(1000)
    await draft.flush()

    expect(draft.getSnapshot()).toBeNull()
    expect(await device.get(KEY)).toBeUndefined()
  })

  it('keeps what was typed before the stored text was read', async () => {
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
    const draft = createDeviceDraft(late, KEY, asText, 300)
    void draft.set('novo')
    for (const read of reads) read('antigo')
    await draft.ready
    expect(draft.getSnapshot()).toBe('novo')
  })
})
