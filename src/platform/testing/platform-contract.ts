import { beforeEach, describe, expect, it } from 'vitest'
import type { Platform, VaultFS, VaultPath } from '@/platform/types'
import { expectVaultFsError } from './vaultfs-contract'

async function restore(platform: Platform): Promise<VaultFS> {
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('this platform keeps its vault itself and must restore it')
  return fs
}

async function paths(fs: VaultFS): Promise<VaultPath[]> {
  return (await fs.list('', { recursive: true })).map((entry) => entry.path)
}

/**
 * Behavior shared by platforms that keep the vault themselves (browser, memory): one active
 * vault, replaced in a single step by a staged one. `make` returns a platform with no vault yet.
 */
export function platformContract(name: string, make: () => Promise<Platform>): void {
  describe(`Platform contract: ${name}`, { timeout: 30_000 }, () => {
    let platform: Platform

    beforeEach(async () => {
      platform = await make()
    })

    it('restores the same vault every time', async () => {
      const first = await restore(platform)
      await first.write('notes/a.md', 'a')

      const second = await restore(platform)

      expect((await second.readText('notes/a.md')).text).toBe('a')
    })

    it('stages into an empty area that the active vault does not see', async () => {
      const active = await restore(platform)
      await active.write('old.md', 'old')

      const staged = await platform.stageVault()
      await staged.fs.write('new.md', 'new')

      expect(await paths(staged.fs)).toEqual(['new.md'])
      expect(await paths(active)).toEqual(['old.md'])
      await staged.discard()
    })

    it('switches the active vault on commit and retires the old one', async () => {
      const active = await restore(platform)
      await active.write('old.md', 'old')
      const seen: VaultPath[][] = []
      active.watch((changed) => {
        seen.push(changed)
      })

      const staged = await platform.stageVault()
      await staged.fs.write('new.md', 'new')
      await staged.commit()

      expect(await paths(await restore(platform))).toEqual(['new.md'])
      expect(await paths(staged.fs)).toEqual(['new.md'])
      await expectVaultFsError(active.write('old.md', 'late edit'), 'unavailable')
      await expectVaultFsError(active.readText('old.md'), 'unavailable')
      await expect.poll(() => seen).toContainEqual([''])
      expect(await paths(await restore(platform))).toEqual(['new.md'])
    })

    it('discards a staged vault without touching the active one', async () => {
      const active = await restore(platform)
      await active.write('old.md', 'old')

      const staged = await platform.stageVault()
      await staged.fs.write('new.md', 'new')
      await staged.discard()

      expect((await (await restore(platform)).readText('old.md')).text).toBe('old')
      await expectVaultFsError(staged.fs.write('again.md', 'x'), 'unavailable')
      await expectVaultFsError(staged.commit(), 'unavailable')
    })

    it('treats a second commit, or a discard after commit, as a no-op', async () => {
      await restore(platform)
      const staged = await platform.stageVault()
      await staged.fs.write('new.md', 'new')

      await Promise.all([staged.commit(), staged.commit()])
      await staged.commit()
      await staged.discard()

      expect(await paths(await restore(platform))).toEqual(['new.md'])
    })

    it('refuses to commit over an active vault that changed after staging', async () => {
      const active = await restore(platform)
      await active.write('old.md', 'old')
      const staged = await platform.stageVault()
      await staged.fs.write('new.md', 'new')

      await active.write('edited-meanwhile.md', 'do not lose me')

      await expectVaultFsError(staged.commit(), 'changed')
      await staged.discard()
      expect(await paths(await restore(platform))).toEqual(['edited-meanwhile.md', 'old.md'])
    })

    it('refuses to commit when another staged vault was committed first', async () => {
      await restore(platform)
      const first = await platform.stageVault()
      const second = await platform.stageVault()
      await first.fs.write('first.md', '1')
      await second.fs.write('second.md', '2')

      await first.commit()

      await expectVaultFsError(second.commit(), 'changed')
      await second.discard()
      expect(await paths(await restore(platform))).toEqual(['first.md'])
    })

    it('keeps device state in the local store', async () => {
      expect(await platform.local.get('theme')).toBeUndefined()

      await platform.local.set('theme', { mode: 'dark', since: 3 })
      expect(await platform.local.get('theme')).toEqual({ mode: 'dark', since: 3 })

      await platform.local.delete('theme')
      expect(await platform.local.get('theme')).toBeUndefined()
    })

    it('answers storage questions without throwing', async () => {
      expect(typeof (await platform.storage.persisted())).toBe('boolean')
      const estimate = await platform.storage.estimate()
      if (estimate !== null) {
        expect(estimate.quota).toBeGreaterThanOrEqual(0)
        expect(estimate.usage).toBeGreaterThanOrEqual(0)
      }
    })
  })
}
