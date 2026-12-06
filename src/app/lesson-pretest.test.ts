import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createPretestStore } from './lesson-pretest'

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

describe('the step before a lesson, on the device', () => {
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

  it('tells its listeners after each change', async () => {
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
    // Nothing changes: nobody is told.
    await store.markSeen('id:L1')
    expect(calls).toBe(afterLoad + 1)
  })
})
