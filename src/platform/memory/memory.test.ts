import { describe, expect, it } from 'vitest'
import { platformContract } from '@/platform/testing/platform-contract'
import { recoveryStoreContract } from '@/platform/testing/recovery-contract'
import { expectVaultFsError, vaultFsContract } from '@/platform/testing/vaultfs-contract'
import type { VaultPath } from '@/platform/types'
import { createMemoryPlatform, createMemoryRecoveryDevice, createMemoryVaultFS } from './memory'

vaultFsContract('memory', () => Promise.resolve(createMemoryVaultFS()))

platformContract('memory', () => Promise.resolve(createMemoryPlatform()))

recoveryStoreContract('memory', () => {
  const device = createMemoryRecoveryDevice()
  return Promise.resolve({ openPage: () => Promise.resolve(device.openPage()) })
})

describe('memory adapter', () => {
  it('reports changes made through another handle to the same vault', async () => {
    const platform = createMemoryPlatform()
    const first = await platform.restoreVault()
    const second = await platform.restoreVault()
    if (first === null || second === null) throw new Error('memory platform always has a vault')
    const seen: VaultPath[][] = []
    first.watch((paths) => {
      seen.push(paths)
    })

    await second.write('from-second.md', 'x')

    await expect.poll(() => seen).toEqual([['from-second.md']])
  })

  it('keeps mtimes strictly increasing when the clock stands still', async () => {
    const fs = createMemoryVaultFS({ now: () => 1_000 })

    const first = await fs.write('a.md', 'aaaa')
    const second = await fs.write('a.md', 'bbbb')

    expect(second.mtime).toBeGreaterThan(first.mtime)
    await expectVaultFsError(fs.write('a.md', 'cccc', { ifUnchanged: first }), 'changed')
  })

  it('keeps going when a watcher throws', async () => {
    const fs = createMemoryVaultFS()
    const seen: VaultPath[][] = []
    fs.watch(() => {
      throw new Error('broken listener')
    })
    fs.watch((paths) => {
      seen.push(paths)
    })

    await fs.write('a.md', 'a')

    await expect.poll(() => seen).toEqual([['a.md']])
  })

  it('shares recovery storage between platforms on one device, like tabs', async () => {
    const recoveryDevice = createMemoryRecoveryDevice()
    const first = createMemoryPlatform({ recoveryDevice })
    const second = createMemoryPlatform({ recoveryDevice })
    first.recovery('v').set('a.md', 'draft')

    expect(second.recovery('v').get('a.md')).toBeNull()
    expect(await second.recovery('v').adoptOrphans()).toEqual([])
    expect(first.recovery('v').get('a.md')).toBe('draft')
  })

  it('reports that it keeps nothing across reloads', async () => {
    const platform = createMemoryPlatform()

    expect(platform.kind).toBe('memory')
    expect(await platform.storage.persisted()).toBe(false)
    expect(await platform.storage.requestPersist()).toBe(false)
    expect(await platform.storage.estimate()).toBeNull()
  })
})
