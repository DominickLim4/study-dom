import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS, type WriteOptions } from '@/platform/types'
import { expectUntouched } from '@/vault/testing/fs-helpers'
import {
  DEFAULT_REVIEW_SETTINGS,
  SETTINGS_PATH,
  isSettingsUnreadableError,
  readReviewSettings,
  updateSettingsFile,
  writeReviewSettings,
} from './settings'

describe('vault settings: an unreadable file', () => {
  const broken = async () => {
    const fs = createMemoryVaultFS()
    await fs.write(SETTINGS_PATH, '{"themes": {"items": [ truncated by a sync')
    return fs
  }

  it('is never written over by default: the change is refused and the file kept', async () => {
    const fs = await broken()
    const error = await expectUntouched(fs, () =>
      updateSettingsFile(fs, (file) => ({ next: { ...file, review: {} }, result: 1 })).catch(
        (caught: unknown) => caught,
      ),
    )
    expect(isSettingsUnreadableError(error)).toBe(true)
  })

  it('is replaced only by a caller that asks for it', async () => {
    const fs = await broken()
    await updateSettingsFile(fs, (file) => ({ next: { ...file, fresh: true }, result: 1 }), {
      overwriteUnreadable: true,
    })
    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({ fresh: true })
  })

  it('still answers a change that writes nothing', async () => {
    const fs = await broken()
    expect(await updateSettingsFile(fs, () => ({ next: null, result: 'same' }))).toBe('same')
  })

  it('refuses a change of the review settings, keeping everything else in the file', async () => {
    const fs = await broken()
    const error = await expectUntouched(fs, () =>
      writeReviewSettings(fs, { newPerDay: 3 }).catch((caught: unknown) => caught),
    )
    expect(isSettingsUnreadableError(error)).toBe(true)
  })
})

describe('vault settings: review', () => {
  it('reads the defaults when the file is absent', async () => {
    expect(await readReviewSettings(createMemoryVaultFS())).toEqual(DEFAULT_REVIEW_SETTINGS)
  })

  it('reads each field on its own: an invalid one takes its default', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ review: { newPerDay: 5, desiredRetention: 0.5 } }),
    )
    expect(await readReviewSettings(fs)).toEqual({ newPerDay: 5, desiredRetention: 0.9 })
    await fs.write(SETTINGS_PATH, 'não é JSON')
    expect(await readReviewSettings(fs)).toEqual(DEFAULT_REVIEW_SETTINGS)
    await fs.write(SETTINGS_PATH, '[1, 2]')
    expect(await readReviewSettings(fs)).toEqual(DEFAULT_REVIEW_SETTINGS)
  })

  it('writes a change keeping the keys it does not know', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      SETTINGS_PATH,
      JSON.stringify({ editor: { width: 70 }, review: { newPerDay: 5, futureKey: true } }),
    )

    expect(await writeReviewSettings(fs, { desiredRetention: 0.85 })).toEqual({
      newPerDay: 5,
      desiredRetention: 0.85,
    })

    expect(JSON.parse((await fs.readText(SETTINGS_PATH)).text)).toEqual({
      editor: { width: 70 },
      review: { newPerDay: 5, futureKey: true, desiredRetention: 0.85 },
    })
  })

  it('refuses values out of bounds before writing', async () => {
    const fs = createMemoryVaultFS()
    await expect(writeReviewSettings(fs, { newPerDay: 201 })).rejects.toThrow(RangeError)
    await expect(writeReviewSettings(fs, { newPerDay: 1.5 })).rejects.toThrow(RangeError)
    await expect(writeReviewSettings(fs, { desiredRetention: 0.98 })).rejects.toThrow(RangeError)
    await expect(writeReviewSettings(fs, { desiredRetention: 0.69 })).rejects.toThrow(RangeError)
    expect(await fs.stat(SETTINGS_PATH)).toBeNull()
    await writeReviewSettings(fs, { newPerDay: 0, desiredRetention: 0.97 })
    expect(await readReviewSettings(fs)).toEqual({ newPerDay: 0, desiredRetention: 0.97 })
  })

  it('writes only over the version it read, and reapplies over a change made meanwhile', async () => {
    const base = createMemoryVaultFS()
    await base.write(SETTINGS_PATH, JSON.stringify({ review: { newPerDay: 5 } }))
    const conditions: (WriteOptions | undefined)[] = []
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path, data, opts) {
        conditions.push(opts)
        if (!raced) {
          // Another device changes the file between the read and this write.
          raced = true
          await base.write(SETTINGS_PATH, JSON.stringify({ review: { newPerDay: 7 }, other: 1 }))
        }
        return base.write(path, data, opts)
      },
    }

    await writeReviewSettings(fs, { desiredRetention: 0.8 })

    expect(conditions).toHaveLength(2)
    expect(conditions.every((opts) => opts?.ifUnchanged !== undefined)).toBe(true)
    expect(JSON.parse((await base.readText(SETTINGS_PATH)).text)).toEqual({
      review: { newPerDay: 7, desiredRetention: 0.8 },
      other: 1,
    })
  })

  it('gives up after repeated conflicts and passes other failures on', async () => {
    const base = createMemoryVaultFS()
    const failing = (code: 'changed' | 'quota'): VaultFS => ({
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      write: () => Promise.reject(new VaultFsError(code, SETTINGS_PATH)),
    })
    await expect(writeReviewSettings(failing('changed'), { newPerDay: 3 })).rejects.toThrow(
      VaultFsError,
    )
    await expect(writeReviewSettings(failing('quota'), { newPerDay: 3 })).rejects.toThrow(
      VaultFsError,
    )
  })
})
