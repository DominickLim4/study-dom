import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { isDeviceId } from '@/vault'
import { DEVICE_ID_KEY, deviceId, newDeviceId } from './device-id'

describe('device id', () => {
  it('makes valid ids', () => {
    for (let n = 0; n < 50; n++) expect(isDeviceId(newDeviceId())).toBe(true)
    expect(newDeviceId((bytes) => bytes.fill(255))).toBe('web-zzzzzzzzzzzz')
  })

  it('is created once and kept on the device', async () => {
    const { local } = createMemoryPlatform()
    const first = await deviceId(local)
    expect(await deviceId(local)).toBe(first)
    expect(await local.get(DEVICE_ID_KEY)).toBe(first)
  })

  it('replaces a stored value that is not a device id', async () => {
    const { local } = createMemoryPlatform()
    await local.set(DEVICE_ID_KEY, '../escape')
    expect(await deviceId(local, () => 'web-abc')).toBe('web-abc')
  })
})
