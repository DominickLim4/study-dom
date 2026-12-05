import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { expectUntouched, withHooks } from '@/vault/testing/fs-helpers'
import {
  DEFAULT_FOLDER_APPEARANCE,
  FOLDER_APPEARANCE_FILE,
  FOLDER_APPEARANCE_LIMITS,
  folderAppearancePath,
  isFolderAppearancePath,
  isFolderIconName,
  parseFolderAppearance,
  readFolderAppearance,
  writeFolderAppearance,
} from './folder-appearance'
import { renameEntry } from './files'
import { HUES } from './hues'
import { moveToTrash, restoreFromTrash } from './trash'

async function withFolder(folder = 'notes/Cálculo'): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(`${folder}/Limites.md`, '# Limites\n')
  return fs
}

async function fileOf(fs: VaultFS, folder: string): Promise<unknown> {
  return JSON.parse((await fs.readText(folderAppearancePath(folder))).text)
}

describe('folder appearance: the file', () => {
  it('lives in the folder itself, as a dotfile', () => {
    expect(FOLDER_APPEARANCE_FILE).toBe('.folder.json')
    expect(folderAppearancePath('notes/Cálculo')).toBe('notes/Cálculo/.folder.json')
    expect(isFolderAppearancePath('notes/Cálculo/.folder.json')).toBe(true)
    expect(isFolderAppearancePath('notes/Cálculo/folder.json')).toBe(false)
    expect(isFolderAppearancePath('notes/Cálculo/.folder.json.md')).toBe(false)
    // The vault's root has no appearance; .studydom is not a folder of the person's.
    expect(isFolderAppearancePath('.folder.json')).toBe(false)
    expect(isFolderAppearancePath('.studydom/x/.folder.json')).toBe(false)
    expect(() => folderAppearancePath('')).toThrow(TypeError)
    expect(() => folderAppearancePath('.studydom/log')).toThrow(TypeError)
  })

  it('takes Lucide icon names: lowercase words joined by hyphens', () => {
    for (const name of [
      'book-open',
      'folder',
      'flask-conical',
      'heart',
      'circle-dot-dashed',
      'tv-2',
    ]) {
      expect(isFolderIconName(name)).toBe(true)
    }
    for (const value of [
      '',
      'Book',
      'book_open',
      '-book',
      'book-',
      'book--open',
      'a b',
      42,
      null,
    ]) {
      expect(isFolderIconName(value)).toBe(false)
    }
    expect(isFolderIconName('a'.repeat(FOLDER_APPEARANCE_LIMITS.iconLength))).toBe(true)
    expect(isFolderIconName('a'.repeat(FOLDER_APPEARANCE_LIMITS.iconLength + 1))).toBe(false)
  })

  it('refuses names of the built-in object properties, which a synced file may carry', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty']) {
      expect(isFolderIconName(name)).toBe(false)
    }
    expect(parseFolderAppearance('{"icon":"constructor","color":"teal"}')).toEqual({
      icon: null,
      color: 'teal',
    })
  })

  it("takes the colour only from the theme's seven hues", () => {
    expect(HUES).toEqual(['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'])
  })
})

describe('folder appearance: reading', () => {
  it('reads icon and colour', () => {
    expect(parseFolderAppearance('{"icon":"book-open","color":"teal"}')).toEqual({
      icon: 'book-open',
      color: 'teal',
    })
  })

  it('falls back to the default, field by field, for anything it does not know', () => {
    expect(DEFAULT_FOLDER_APPEARANCE).toEqual({ icon: null, color: null })
    expect(parseFolderAppearance('{"icon":"Book Open","color":"teal"}')).toEqual({
      icon: null,
      color: 'teal',
    })
    expect(parseFolderAppearance('{"icon":"book","color":"#ff0000"}')).toEqual({
      icon: 'book',
      color: null,
    })
    expect(parseFolderAppearance('{"icon":7,"color":["teal"]}')).toEqual(DEFAULT_FOLDER_APPEARANCE)
    for (const text of ['', '{ não é json', '[]', '"teal"', 'null', '42']) {
      expect(parseFolderAppearance(text)).toEqual(DEFAULT_FOLDER_APPEARANCE)
    }
    const huge = JSON.stringify({
      icon: 'book',
      pad: 'x'.repeat(FOLDER_APPEARANCE_LIMITS.fileBytes),
    })
    expect(parseFolderAppearance(huge)).toEqual(DEFAULT_FOLDER_APPEARANCE)
  })

  it('never takes a value from the prototype', () => {
    expect(parseFolderAppearance('{"__proto__":{"icon":"book"}}')).toEqual(
      DEFAULT_FOLDER_APPEARANCE,
    )
  })

  it('reads the default with no stat when the folder has no file', async () => {
    const fs = await withFolder()
    expect(await readFolderAppearance(fs, 'notes/Cálculo')).toEqual({
      appearance: DEFAULT_FOLDER_APPEARANCE,
      stat: null,
      unreadable: false,
    })
  })

  it('tells an unreadable file apart, and reads it as the default', async () => {
    const fs = await withFolder()
    await fs.write(folderAppearancePath('notes/Cálculo'), '{ cortado')
    const read = await readFolderAppearance(fs, 'notes/Cálculo')
    expect(read.appearance).toEqual(DEFAULT_FOLDER_APPEARANCE)
    expect(read.unreadable).toBe(true)
    expect(read.stat).not.toBeNull()
  })
})

describe('folder appearance: writing', () => {
  it('creates the file in the folder with what was set', async () => {
    const fs = await withFolder()
    const result = await writeFolderAppearance(fs, 'notes/Cálculo', {
      icon: 'sigma',
      color: 'purple',
    })
    expect(result).toMatchObject({
      status: 'saved',
      appearance: { icon: 'sigma', color: 'purple' },
    })
    expect(await fileOf(fs, 'notes/Cálculo')).toEqual({ icon: 'sigma', color: 'purple' })
    expect((await readFolderAppearance(fs, 'notes/Cálculo')).appearance).toEqual({
      icon: 'sigma',
      color: 'purple',
    })
  })

  it('changes only the fields given and keeps keys it does not know', async () => {
    const fs = await withFolder()
    await fs.write(
      folderAppearancePath('notes/Cálculo'),
      JSON.stringify({ icon: 'sigma', color: 'purple', cover: 'x.png' }),
    )
    await writeFolderAppearance(fs, 'notes/Cálculo', { color: 'green' })
    expect(await fileOf(fs, 'notes/Cálculo')).toEqual({
      icon: 'sigma',
      color: 'green',
      cover: 'x.png',
    })
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: null })
    expect(await fileOf(fs, 'notes/Cálculo')).toEqual({ color: 'green', cover: 'x.png' })
  })

  it('writes nothing when nothing changes', async () => {
    const fs = await withFolder()
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'sigma' })
    const result = await expectUntouched(fs, () =>
      writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'sigma' }),
    )
    expect(result.status).toBe('saved')
    // Back to the default in a folder with no file: no file is created.
    const other = await withFolder('notes/Física')
    await expectUntouched(other, () =>
      writeFolderAppearance(other, 'notes/Física', { icon: null, color: null }),
    )
  })

  it('never removes the file, so a folder that holds only it does not vanish', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/Vazia/.keep', '')
    await writeFolderAppearance(fs, 'notes/Vazia', { icon: 'inbox' })
    await fs.remove('notes/Vazia/.keep')
    await writeFolderAppearance(fs, 'notes/Vazia', { icon: null })
    expect(await fileOf(fs, 'notes/Vazia')).toEqual({})
    expect(await fs.stat('notes/Vazia')).not.toBeNull()
  })

  it('refuses a folder that is not there, and creates nothing', async () => {
    const fs = await withFolder()
    await expectUntouched(fs, async () => {
      expect(await writeFolderAppearance(fs, 'notes/Sumiu', { icon: 'book' })).toEqual({
        status: 'missing',
      })
      // A note is not a folder.
      expect(await writeFolderAppearance(fs, 'notes/Cálculo/Limites.md', { icon: 'book' })).toEqual(
        { status: 'missing' },
      )
    })
  })

  it('refuses invalid values before writing', async () => {
    const fs = await withFolder()
    await expectUntouched(fs, async () => {
      await expect(
        writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'Not An Icon' }),
      ).rejects.toThrow(TypeError)
      await expect(
        writeFolderAppearance(fs, 'notes/Cálculo', { color: 'pink' as never }),
      ).rejects.toThrow(TypeError)
      await expect(writeFolderAppearance(fs, '', { icon: 'book' })).rejects.toThrow(TypeError)
    })
  })

  it('never writes over an unreadable file unless asked to', async () => {
    const fs = await withFolder()
    await fs.write(folderAppearancePath('notes/Cálculo'), '{ cortado')
    await expectUntouched(fs, async () => {
      expect(await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'book' })).toEqual({
        status: 'unreadable',
      })
    })
    const result = await writeFolderAppearance(
      fs,
      'notes/Cálculo',
      { icon: 'book' },
      { overwriteUnreadable: true },
    )
    expect(result.status).toBe('saved')
    expect(await fileOf(fs, 'notes/Cálculo')).toEqual({ icon: 'book' })
  })

  it('writes against the version it read: a change made meanwhile elsewhere is kept', async () => {
    const base = await withFolder()
    await base.write(folderAppearancePath('notes/Cálculo'), JSON.stringify({ icon: 'sigma' }))
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        if (raced || path !== folderAppearancePath('notes/Cálculo')) return
        raced = true
        // Another device sets the colour between this read and this write.
        await base.write(path, JSON.stringify({ icon: 'sigma', color: 'blue', extra: 1 }))
      },
    })
    const result = await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'pi' })
    expect(result).toMatchObject({ status: 'saved', appearance: { icon: 'pi', color: 'blue' } })
    expect(await fileOf(base, 'notes/Cálculo')).toEqual({ icon: 'pi', color: 'blue', extra: 1 })
  })

  it('a file created elsewhere meanwhile is not written over either', async () => {
    const base = await withFolder()
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async (path) => {
        if (raced || path !== folderAppearancePath('notes/Cálculo')) return
        raced = true
        await base.write(path, JSON.stringify({ color: 'red' }))
      },
    })
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'pi' })
    expect(await fileOf(base, 'notes/Cálculo')).toEqual({ color: 'red', icon: 'pi' })
  })
})

describe('folder appearance travels with the folder (Z3)', () => {
  it('survives a rename and a move', async () => {
    const fs = await withFolder()
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'sigma', color: 'purple' })
    await renameEntry(fs, 'notes/Cálculo', 'notes/Cálculo I')
    expect((await readFolderAppearance(fs, 'notes/Cálculo I')).appearance).toEqual({
      icon: 'sigma',
      color: 'purple',
    })
    await renameEntry(fs, 'notes/Cálculo I', 'notes/Faculdade/Cálculo I')
    expect((await readFolderAppearance(fs, 'notes/Faculdade/Cálculo I')).appearance).toEqual({
      icon: 'sigma',
      color: 'purple',
    })
  })

  it('goes to the trash with the folder and comes back with it', async () => {
    const fs = await withFolder()
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'sigma' })
    const item = await moveToTrash(fs, 'notes/Cálculo')
    expect(await fs.stat(folderAppearancePath('notes/Cálculo'))).toBeNull()
    await restoreFromTrash(fs, item.id)
    expect((await readFolderAppearance(fs, 'notes/Cálculo')).appearance.icon).toBe('sigma')
  })
})
