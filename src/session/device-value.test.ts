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
  })

  it('takes the default when the device fails to answer, and still works', async () => {
    const failing: LocalStore = {
      get: () => Promise.reject(new Error('no')),
      set: () => Promise.reject(new Error('no')),
      delete: () => Promise.resolve(),
    }
    const value = deviceValue(failing, 'k', parse)
    await settled()
    expect(value.getSnapshot()).toEqual([])
    value.update(() => ['x'])
    await settled()
    expect(value.getSnapshot()).toEqual(['x'])
  })
})
