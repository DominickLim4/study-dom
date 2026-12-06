import { beforeEach, describe, expect, it } from 'vitest'
import type { BackupFolder } from '@/platform/types'
import { expectVaultFsError } from './vaultfs-contract'

/** What sits right inside the folder, by name: a file's text, or 'dir' for a folder. */
export type FolderListing = Record<string, string>

export interface BackupFolderFixture {
  folder: BackupFolder
  /** Puts a file or a folder (with a file inside) there behind the adapter's back. */
  seed: (entries: FolderListing) => Promise<void>
  /** Everything right inside the folder, read behind the adapter's back. */
  listing: () => Promise<FolderListing>
}

const text = (value: string) => new TextEncoder().encode(value)

/**
 * Behavior every BackupFolder must share. `make` returns an empty folder the person granted, apart
 * from the folders of the other tests.
 */
export function backupFolderContract(name: string, make: () => Promise<BackupFolderFixture>): void {
  describe(`BackupFolder contract: ${name}`, { timeout: 30_000 }, () => {
    let fixture: BackupFolderFixture

    beforeEach(async () => {
      fixture = await make()
    })

    it('is granted once the person chose it', async () => {
      expect(await fixture.folder.access()).toBe('granted')
    })

    it('writes a file and leaves nothing else behind (no temporary file)', async () => {
      await fixture.folder.writeFile('study-dom-2026-12-06.zip', text('copia'))

      expect(await fixture.listing()).toEqual({ 'study-dom-2026-12-06.zip': 'copia' })
      expect(await fixture.folder.fileNames()).toEqual(['study-dom-2026-12-06.zip'])
    })

    it('replaces a file of the same name', async () => {
      await fixture.folder.writeFile('study-dom-2026-12-06.zip', text('manhã'))
      await fixture.folder.writeFile('study-dom-2026-12-06.zip', text('noite, mais longa'))

      expect(await fixture.listing()).toEqual({ 'study-dom-2026-12-06.zip': 'noite, mais longa' })
    })

    it('refuses to write over a folder named like the copy, and never removes it', async () => {
      await fixture.seed({ 'study-dom-2026-12-06.zip': 'dir' })

      await expectVaultFsError(
        fixture.folder.writeFile('study-dom-2026-12-06.zip', text('copia')),
        'invalid-path',
      )

      expect(await fixture.listing()).toEqual({ 'study-dom-2026-12-06.zip': 'dir' })
    })

    it('lists files only, never folders', async () => {
      await fixture.seed({ 'notas.txt': 'minhas', 'study-dom-2026-01-01.zip': 'dir' })

      expect(await fixture.folder.fileNames()).toEqual(['notas.txt'])
    })

    it('removes one file and touches nothing else', async () => {
      await fixture.seed({ 'notas.txt': 'minhas', fotos: 'dir', 'study-dom-2026-01-01.zip': 'a' })

      await fixture.folder.removeFile('study-dom-2026-01-01.zip')

      expect(await fixture.listing()).toEqual({ 'notas.txt': 'minhas', fotos: 'dir' })
    })

    it('refuses to remove a folder, even one named like a copy', async () => {
      await fixture.seed({ 'study-dom-2026-01-01.zip': 'dir' })

      await expect(fixture.folder.removeFile('study-dom-2026-01-01.zip')).rejects.toThrow()

      expect(await fixture.listing()).toEqual({ 'study-dom-2026-01-01.zip': 'dir' })
    })

    it('reports a file that is not there as not-found', async () => {
      await expectVaultFsError(fixture.folder.removeFile('study-dom-2026-01-01.zip'), 'not-found')
    })

    it('refuses anything but a plain file name', async () => {
      await fixture.seed({ fotos: 'dir' })
      for (const bad of ['', '.', '..', 'fotos/a.zip', '../a.zip', 'a\\b.zip', 'a\0b']) {
        await expectVaultFsError(fixture.folder.writeFile(bad, text('x')), 'invalid-path')
        await expectVaultFsError(fixture.folder.removeFile(bad), 'invalid-path')
      }
      expect(await fixture.listing()).toEqual({ fotos: 'dir' })
    })
  })
}
