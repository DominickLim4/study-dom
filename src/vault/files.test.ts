import { describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { exportVault, importVault } from './archive'
import { ATTACHMENTS_DIR, addAttachment, createFolder } from './files'
import { folderName, isFolderPlaceholder } from './names'
import { expectUntouched, files, twoTabs } from './testing/fs-helpers'
import { createVault } from './vault'

describe('createFolder', () => {
  it('creates an empty folder as a folder holding only a hidden placeholder', async () => {
    const fs = createMemoryVaultFS()

    await createFolder(fs, 'notes/Grafos')

    expect((await fs.list('notes/Grafos')).map((entry) => entry.path)).toEqual([
      'notes/Grafos/.keep',
    ])
    expect(isFolderPlaceholder('notes/Grafos/.keep')).toBe(true)
    expect(await files(fs)).toEqual({ 'notes/Grafos/.keep': '' })
  })

  it('keeps the empty folder through an export and an import', async () => {
    const fs = createMemoryVaultFS()
    await createVault(fs)
    await createFolder(fs, 'notes/vazia')

    const staged = await createMemoryPlatform().stageVault()
    await importVault(staged.fs, await exportVault(fs))

    expect(await staged.fs.stat('notes/vazia')).not.toBeNull()
    expect((await staged.fs.list('notes/vazia')).map((entry) => entry.path)).toEqual([
      'notes/vazia/.keep',
    ])
  })

  it('refuses a folder that exists, even with another case, without writing', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/a.md', 'a')

    await expectUntouched(fs, async () => {
      await expectVaultFsError(createFolder(fs, 'notes'), 'exists')
      await expectVaultFsError(createFolder(fs, 'Notes'), 'exists')
      await expectVaultFsError(createFolder(fs, 'notes/a.md'), 'exists')
    })
  })

  it('lets only one of two tabs create the same folder', async () => {
    const [tab1, tab2] = await twoTabs(createMemoryPlatform())

    const results = await Promise.allSettled([
      createFolder(tab1, 'pasta'),
      createFolder(tab2, 'pasta'),
    ])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await files(tab1)).toEqual({ 'pasta/.keep': '' })
  })

  it('refuses the root, the metadata folder and invalid names', async () => {
    const fs = createMemoryVaultFS()

    await expectUntouched(fs, async () => {
      await expectVaultFsError(createFolder(fs, ''), 'invalid-path')
      await expectVaultFsError(createFolder(fs, '.studydom/x'), 'invalid-path')
      await expectVaultFsError(createFolder(fs, 'pasta.'), 'invalid-path')
    })
  })
})

describe('folderName', () => {
  it('applies the note title rules without an extension and without a default', () => {
    expect(folderName('Algoritmos')).toBe('Algoritmos')
    expect(folderName('Aula 1: grafos')).toBe('Aula 1 grafos')
    expect(folderName('CON')).toBe('CON_')
    expect(folderName('')).toBeNull()
    expect(folderName('???')).toBeNull()
  })
})

describe('addAttachment', () => {
  it('stores the bytes under attachments/ with a usable name', async () => {
    const fs = createMemoryVaultFS()
    const bytes = new Uint8Array([137, 80, 78, 71])

    const path = await addAttachment(fs, bytes, 'Captura de tela: 1.png')

    expect(ATTACHMENTS_DIR).toBe('attachments')
    expect(path).toBe('attachments/Captura de tela 1.png')
    expect(Array.from((await fs.readBytes(path)).bytes)).toEqual([137, 80, 78, 71])
  })

  it('numbers a name that is taken, before the extension, and never replaces a file', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('attachments/image.png', 'old')

    const second = await addAttachment(fs, new Uint8Array([1]), 'image.png')
    const third = await addAttachment(fs, new Uint8Array([2]), 'IMAGE.png')

    expect([second, third]).toEqual(['attachments/image 2.png', 'attachments/IMAGE 3.png'])
    expect((await fs.readText('attachments/image.png')).text).toBe('old')
  })

  it('names an attachment without a usable name', async () => {
    const fs = createMemoryVaultFS()

    expect(await addAttachment(fs, new Uint8Array([1]), '')).toBe('attachments/anexo')
    expect(await addAttachment(fs, new Uint8Array([1]), '.keep')).toBe('attachments/keep')
  })
})
