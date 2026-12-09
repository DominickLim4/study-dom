import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { LocalStore } from '@/platform/types'
import { deviceValue } from './device-value'

const parse = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((one): one is string => typeof one === 'string') : []

async function settled() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('deviceValue', () => {
  it('is null until the device answers, then what it keeps, read through `parse`', async () => {
    const { local } = createMemoryPlatform()
    await local.set('k', ['a', 3, 'b'])
    const value = deviceValue(local, 'k', parse)
    expect(value.getSnapshot()).toBeNull()
    await settled()
    expect(value.getSnapshot()).toEqual(['a', 'b'])
  })

  it('is one store per device and key, so every screen sees the same value', () => {
    const { local } = createMemoryPlatform()
    expect(deviceValue(local, 'k', parse)).toBe(deviceValue(local, 'k', parse))
    expect(deviceValue(local, 'k', parse)).not.toBe(deviceValue(local, 'other', parse))
  })

  it('shows a change at once, tells who listens and keeps it on the device', async () => {
    const { local } = createMemoryPlatform()
    const value = deviceValue(local, 'k', parse)
    await settled()
    let heard = 0
    const stop = value.subscribe(() => {
      heard++
    })
    value.update((list) => [...list, 'novo'])
    expect(value.getSnapshot()).toEqual(['novo'])
    expect(heard).toBe(1)
    stop()
    await settled()
    expect(await local.get('k')).toEqual(['novo'])
  })

  it('keeps a change made before the device answered, over the older value it brings', async () => {
    const { local } = createMemoryPlatform()
    await local.set('k', ['velho'])
    const value = deviceValue(local, 'k', parse)
    value.update((list) => [...list, 'agora'])
    await settled()
    expect(value.getSnapshot()).toEqual(['velho', 'agora'])
    // What the device keeps is what it had with the change, never the default with the change.
    expect(await local.get('k')).toEqual(['velho', 'agora'])
  })

  it('never writes before the device answered: what it had is not overwritten meanwhile', async () => {
    const { local } = createMemoryPlatform()
    await local.set('k', ['velho'])
    const written: unknown[] = []
    const watched: LocalStore = {
      get: (key) => local.get(key),
      set: (key, value) => {
        written.push(value)
        return local.set(key, value)
      },
      delete: (key) => local.delete(key),
    }
    const value = deviceValue(watched, 'k', parse)
    value.update((list) => [...list, 'agora'])
    expect(written).toEqual([])
    await settled()
    expect(written).toEqual([['velho', 'agora']])
  })

  it('after a read that failed, writes nothing until a read works, then keeps both', async () => {
    const { local } = createMemoryPlatform()
    await local.set('k', ['guardado'])
    let failures = 1
    const written: unknown[] = []
    const flaky: LocalStore = {
      get: (key) => (failures-- > 0 ? Promise.reject(new Error('busy')) : local.get(key)),
      set: (key, value) => {
        written.push(value)
        return local.set(key, value)
      },
      delete: (key) => local.delete(key),
    }
    const value = deviceValue(flaky, 'k', parse)
    await settled()
    // The read failed: the screen works on the default, and nothing is written over the device.
    expect(value.getSnapshot()).toEqual([])
    value.update((list) => [...list, 'novo'])
    expect(value.getSnapshot()).toEqual(['novo'])
    expect(written).toEqual([])
    // The change asks again; this time the device answers, and its value comes with the change.
    await settled()
    expect(value.getSnapshot()).toEqual(['guardado', 'novo'])
    expect(written).toEqual([['guardado', 'novo']])
    expect(await local.get('k')).toEqual(['guardado', 'novo'])
  })

  it('takes the default when the device fails to answer, and still works', async () => {
    const written: unknown[] = []
    const failing: LocalStore = {
      get: () => Promise.reject(new Error('no')),
      set: (_key, value) => {
        written.push(value)
        return Promise.reject(new Error('no'))
      },
      delete: () => Promise.resolve(),
    }
    const value = deviceValue(failing, 'k', parse)
    await settled()
    expect(value.getSnapshot()).toEqual([])
    value.update(() => ['x'])
    await settled()
    expect(value.getSnapshot()).toEqual(['x'])
    expect(written).toEqual([])
  })
})
