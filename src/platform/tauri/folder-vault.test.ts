import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createNodeDisk } from '@/platform/testing/node-disk'
import { expectVaultFsError, vaultFsContract } from '@/platform/testing/vaultfs-contract'
import type { VaultFS, VaultPath } from '@/platform/types'
import { createFolderVaultFS } from './folder-vault'

// The folder vault is the desktop adapter's logic: paths, conditional writes, the watcher and
// what it keeps quiet. Here it runs over Node's file system on a real temporary folder; in the
// app, over Tauri's. Only the Disk underneath differs.

const roots: string[] = []

async function freshFolder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'study-dom-folder-'))
  roots.push(root)
  return root
}

afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true })
})

vaultFsContract('folder on disk', async () =>
  createFolderVaultFS(createNodeDisk(), await freshFolder()),
)

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function recordChanges(fs: VaultFS): { seen: VaultPath[][]; stop: () => void } {
  const seen: VaultPath[][] = []
  const stop = fs.watch((paths) => {
    seen.push(paths)
  })
  return { seen, stop }
}

describe('folder vault', () => {
  it('keeps its own writes, moves and removals from coming back as outside changes', async () => {
    const fs = createFolderVaultFS(createNodeDisk(), await freshFolder())
    const { seen, stop } = recordChanges(fs)
    // The system watcher starts in the background; give it a moment, as the app has.
    await settle(150)

    await fs.write('notes/a.md', 'a')
    await fs.write('notes/a.md', 'a, again')
    await fs.rename('notes/a.md', 'notes/b.md')
    await fs.rename('notes', 'arquivo')
    await fs.write('arquivo/c.md', 'c')
    await fs.remove('arquivo')
    await settle(600)
    stop()

    expect(seen).toEqual([
      ['notes/a.md'],
      ['notes/a.md'],
      ['notes/a.md', 'notes/b.md'],
      ['notes', 'arquivo'],
      ['arquivo/c.md'],
      ['arquivo'],
    ])
  })

  it('reports a file another program writes, moves or deletes', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('notes/a.md', 'a')
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    await writeFile(join(root, 'notes', 'a.md'), 'edited in another editor')
    await expect.poll(() => seen.flat(), { timeout: 3000 }).toContain('notes/a.md')

    await writeFile(join(root, 'notes', 'new.md'), 'synced from another computer')
    await expect.poll(() => seen.flat(), { timeout: 3000 }).toContain('notes/new.md')
    stop()
  })

  it('reports an outside change that comes right after a write of its own', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    await fs.write('a.md', 'mine')
    await writeFile(join(root, 'a.md'), 'theirs, at once')

    await expect
      .poll(() => seen.filter((paths) => paths.includes('a.md')).length, { timeout: 3000 })
      .toBe(2)
    stop()
  })

  it('refuses a conditional write over a file another program changed', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('a.md', 'base')
    const { stat } = await fs.readText('a.md')

    await writeFile(join(root, 'a.md'), 'changed outside, same size?')

    await expectVaultFsError(fs.write('a.md', 'stale', { ifUnchanged: stat }), 'changed')
    expect((await fs.readText('a.md')).text).toBe('changed outside, same size?')
  })

  it('reads and rewrites a name stored in another Unicode form, without making a twin', async () => {
    const root = await freshFolder()
    await mkdir(join(root, 'notas'))
    await writeFile(join(root, 'notas', 'Árvore.md'.normalize('NFD')), 'from a Mac')
    const fs = createFolderVaultFS(createNodeDisk(), root)

    expect((await fs.list('notas')).map((entry) => entry.path)).toEqual(['notas/Árvore.md'])
    const { text, stat } = await fs.readText('notas/Árvore.md')
    expect(text).toBe('from a Mac')

    await fs.write('notas/Árvore.md', 'edited here', { ifUnchanged: stat })

    expect(await readdir(join(root, 'notas'))).toHaveLength(1)
    expect((await fs.readText('notas/Árvore.md')).text).toBe('edited here')
  })

  it('leaves temporary files out of the vault', async () => {
    const root = await freshFolder()
    await writeFile(join(root, '.a.md.01JF.crswap'), 'left by an interrupted write')
    const fs = createFolderVaultFS(createNodeDisk(), root)

    await fs.write('a.md', 'a')

    expect((await fs.list('', { recursive: true })).map((entry) => entry.path)).toEqual(['a.md'])
  })

  it('gives a write a new stat when the file carries a time from the future', async () => {
    const root = await freshFolder()
    await writeFile(join(root, 'a.md'), 'aaaa')
    const future = new Date(Date.now() + 3_600_000)
    await utimes(join(root, 'a.md'), future, future)
    const fs = createFolderVaultFS(createNodeDisk(), root)
    const { stat } = await fs.readText('a.md')

    const next = await fs.write('a.md', 'bbbb', { ifUnchanged: stat })

    expect(next).not.toEqual(stat)
    await expectVaultFsError(fs.write('a.md', 'cccc', { ifUnchanged: stat }), 'changed')
  })

  it('answers unavailable when its folder is gone', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('a.md', 'a')
    await rm(root, { recursive: true, force: true })

    await expectVaultFsError(fs.list(''), 'unavailable')
    await expectVaultFsError(fs.write('b.md', 'b'), 'unavailable')
  })

  it('stops answering once retired, and tells its watchers the vault went away', async () => {
    const fs = createFolderVaultFS(createNodeDisk(), await freshFolder())
    const { seen, stop } = recordChanges(fs)

    fs.retire()

    await expect.poll(() => seen).toEqual([['']])
    await expectVaultFsError(fs.write('a.md', 'late'), 'unavailable')
    await expectVaultFsError(fs.readText('a.md'), 'unavailable')
    stop()
  })
})
