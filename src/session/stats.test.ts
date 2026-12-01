import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { createVault } from '@/vault'
import { measureVault } from './stats'

describe('measureVault', () => {
  it('counts files and bytes, and which files are content', async () => {
    const fs = createMemoryVaultFS()
    await createVault(fs)
    await fs.write('notes/grafos.md', '# Grafos\n')
    await fs.write('notes/arvores/avl.md', 'AVL')
    const meta = await fs.stat('.studydom/vault.json')

    const stats = await measureVault(fs)

    expect(stats).toEqual({
      files: 3,
      bytes: (meta?.size ?? 0) + 9 + 3,
      contentFiles: 2,
      exceedsImportLimits: false,
    })
  })

  it('says zero for an empty vault', async () => {
    expect(await measureVault(createMemoryVaultFS())).toEqual({
      files: 0,
      bytes: 0,
      contentFiles: 0,
      exceedsImportLimits: false,
    })
  })

  it('flags a vault that could not be imported back', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('a.md', '12345')
    await fs.write('b.md', '12345')

    expect((await measureVault(fs, { maxFiles: 1, maxTotalBytes: 100 })).exceedsImportLimits).toBe(
      true,
    )
    expect((await measureVault(fs, { maxFiles: 10, maxTotalBytes: 9 })).exceedsImportLimits).toBe(
      true,
    )
    expect((await measureVault(fs, { maxFiles: 2, maxTotalBytes: 10 })).exceedsImportLimits).toBe(
      false,
    )
  })
})
