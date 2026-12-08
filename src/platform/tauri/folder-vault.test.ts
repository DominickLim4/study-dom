import { mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createNodeDisk } from '@/platform/testing/node-disk'
import { expectVaultFsError, vaultFsContract } from '@/platform/testing/vaultfs-contract'
import type { VaultFS, VaultPath } from '@/platform/types'
import { DiskError, type Disk, type DiskEvent } from './disk'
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

  it('writes at once when the clock is hours behind the file, without moving its time ahead', async () => {
    const root = await freshFolder()
    await writeFile(join(root, 'a.md'), 'aaaa')
    const ahead = new Date(Date.now() + 3 * 3_600_000)
    await utimes(join(root, 'a.md'), ahead, ahead)
    const fs = createFolderVaultFS(createNodeDisk(), root)
    const { stat } = await fs.readText('a.md')

    const started = Date.now()
    const first = await fs.write('a.md', 'bbbb', { ifUnchanged: stat })
    const second = await fs.write('a.md', 'cccc', { ifUnchanged: first })

    expect(Date.now() - started).toBeLessThan(1000)
    expect(second).not.toEqual(first)
    // The file takes the clock's time: nothing pushes it further into the future.
    expect(second.mtime).toBeLessThan(Date.now() + 1000)
  })

  it('rewrites a file again and again on a disk that keeps times in two-second steps', async () => {
    // FAT32 (a pen drive) keeps a file's time in steps of two seconds, rounded down: a rewrite
    // within the same two seconds gets the time of the version it replaces, while the clock is
    // already past it.
    const root = await freshFolder()
    const base = createNodeDisk()
    const disk: Disk = {
      ...base,
      async lstat(path) {
        const stat = await base.lstat(path)
        return stat === null ? null : { ...stat, mtime: Math.floor(stat.mtime / 2000) * 2000 }
      },
    }
    const fs = createFolderVaultFS(disk, root)

    let stat = await fs.write('a.md', 'one')
    for (const text of ['two', 'three', 'four']) {
      const next = await fs.write('a.md', text, { ifUnchanged: stat })
      expect(next).not.toEqual(stat)
      stat = next
    }

    expect(await fs.readText('a.md')).toEqual({ text: 'four', stat })
  }, 15_000)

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

/** Saves `text` at `path` as another program would, with a time of its own. */
async function saveOutside(path: string, text: string, aheadMs = 5000): Promise<void> {
  await writeFile(path, text)
  const at = new Date(Date.now() + aheadMs)
  await utimes(path, at, at)
}

describe('folder vault, racing other programs', () => {
  it('does not take an outside save that lands right after its own swap for its own', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    let interfere = false
    const disk: Disk = {
      ...base,
      async rename(from, to) {
        await base.rename(from, to)
        if (!interfere) return
        interfere = false
        await saveOutside(to, 'saved by another program')
      },
    }
    const fs = createFolderVaultFS(disk, root)
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    const first = await fs.write('a.md', 'v0')
    interfere = true
    const second = await fs.write('a.md', 'v1 of the app', { ifUnchanged: first })

    await expectVaultFsError(fs.write('a.md', 'v2 of the app', { ifUnchanged: second }), 'changed')
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('saved by another program')
    // Two writes of its own, and the outside save after them.
    await expect
      .poll(() => seen.filter((paths) => paths.includes('a.md')).length, { timeout: 3000 })
      .toBeGreaterThanOrEqual(3)
    stop()
  })

  it('never replaces a file another program creates while it writes a new one', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    let intrude = false
    const before = async (to: string) => {
      if (!intrude || !to.endsWith('new.md')) return
      intrude = false
      await saveOutside(to, 'theirs')
    }
    const disk: Disk = {
      ...base,
      async move(from, to) {
        await before(to)
        await base.move(from, to)
      },
      async rename(from, to) {
        await before(to)
        await base.rename(from, to)
      },
    }
    const fs = createFolderVaultFS(disk, root)

    intrude = true
    await expectVaultFsError(fs.write('new.md', 'mine', { ifUnchanged: null }), 'exists')

    expect(await readFile(join(root, 'new.md'), 'utf8')).toBe('theirs')
    expect(await readdir(root)).toEqual(['new.md'])
  })

  it('never moves a file or folder over one another program creates meanwhile', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    let intrude: 'file' | 'folder' | null = null
    const before = async (to: string) => {
      if (intrude === 'file') await saveOutside(to, 'theirs')
      if (intrude === 'folder') await mkdir(to)
      intrude = null
    }
    const disk: Disk = {
      ...base,
      async move(from, to) {
        await before(to)
        await base.move(from, to)
      },
      async rename(from, to) {
        await before(to)
        await base.rename(from, to)
      },
    }
    const fs = createFolderVaultFS(disk, root)
    await fs.write('a.md', 'mine')
    await fs.write('notes/c.md', 'c')

    intrude = 'file'
    await expectVaultFsError(fs.rename('a.md', 'b.md'), 'exists')
    expect(await readFile(join(root, 'b.md'), 'utf8')).toBe('theirs')
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('mine')

    intrude = 'folder'
    await expectVaultFsError(fs.rename('notes', 'arquivo'), 'exists')
    expect(await readdir(join(root, 'notes'))).toEqual(['c.md'])
  })

  it('checks the file again before each retry while another program holds it', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    let busyOnce = false
    const disk: Disk = {
      ...base,
      async rename(from, to) {
        if (busyOnce) {
          busyOnce = false
          // The program that held the file saves it, then lets go.
          await saveOutside(to, 'saved while the app waited')
          throw new DiskError('busy', 'the file is in use')
        }
        await base.rename(from, to)
      },
    }
    const fs = createFolderVaultFS(disk, root)
    const stat = await fs.write('a.md', 'v0')

    busyOnce = true
    await expectVaultFsError(fs.write('a.md', 'mine', { ifUnchanged: stat }), 'changed')

    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('saved while the app waited')
  })

  it('reports an outside edit of a file it just moved', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('a.md', 'v0')
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    await fs.rename('a.md', 'b.md')
    await settle(300)
    const ownReports = seen.length
    await writeFile(join(root, 'b.md'), 'edited in another editor, longer')

    await expect.poll(() => seen.slice(ownReports).flat(), { timeout: 3000 }).toContain('b.md')
    stop()
  })

  it('reports an outside edit inside a folder it just moved', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('notes/a.md', 'v0')
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    await fs.rename('notes', 'arquivo')
    await settle(300)
    const ownReports = seen.length
    await writeFile(join(root, 'arquivo', 'a.md'), 'edited in another editor, longer')

    await expect
      .poll(() => seen.slice(ownReports).flat(), { timeout: 3000 })
      .toContain('arquivo/a.md')
    stop()
  })

  it('treats an overflow of the system watcher as a change to every top-level entry', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    const system: { deliver?: (events: DiskEvent[]) => void } = {}
    const disk: Disk = {
      ...base,
      // A watcher whose buffer overflowed: the changes themselves never arrive.
      watch(_path, onEvents) {
        system.deliver = onEvents
        return Promise.resolve(() => undefined)
      },
    }
    const fs = createFolderVaultFS(disk, root)
    await fs.write('notes/a.md', 'a')
    await fs.write('old/b.md', 'b')
    const { seen, stop } = recordChanges(fs)
    await settle(150)
    const ownReports = seen.length

    await rm(join(root, 'old'), { recursive: true })
    await writeFile(join(root, 'nova.md'), 'synced')
    system.deliver?.([{ kind: 'rescan', paths: [] }])

    await expect
      .poll(() => [...new Set(seen.slice(ownReports).flat())].sort(), { timeout: 3000 })
      .toEqual(['notes', 'nova.md', 'old'])
    stop()
  })
})

describe('folder vault, events as FSEvents sends them', () => {
  // Recorded on macOS 27 (APFS) through the file system plugin's watcher, without its debouncer.
  it('reports a folder another program creates, then renames, under every name', async () => {
    const root = await freshFolder()
    const system: { deliver?: (events: DiskEvent[]) => void } = {}
    const disk: Disk = {
      ...createNodeDisk(),
      watch(_path, onEvents) {
        system.deliver = onEvents
        return Promise.resolve(() => undefined)
      },
    }
    const fs = createFolderVaultFS(disk, root)
    const { seen, stop } = recordChanges(fs)
    await settle(50)
    const at = (path: string) => join(root, path)

    await mkdir(at('pasta'))
    await writeFile(at('pasta/x.md'), 'x')
    system.deliver?.([
      { kind: 'create', paths: [at('pasta')] },
      { kind: 'create', paths: [at('pasta/x.md')] },
      { kind: 'modify', paths: [at('pasta/x.md')] },
    ])
    await expect.poll(() => seen.flat().sort(), { timeout: 3000 }).toEqual(['pasta', 'pasta/x.md'])

    seen.length = 0
    await rename(at('pasta'), at('pasta-nova'))
    system.deliver?.([
      { kind: 'create', paths: [at('pasta')] },
      { kind: 'rename', paths: [at('pasta')] },
      { kind: 'rename', paths: [at('pasta-nova')] },
    ])
    await expect.poll(() => seen.flat().sort(), { timeout: 3000 }).toEqual(['pasta', 'pasta-nova'])
    stop()
  })
})

describe('folder vault, housekeeping', () => {
  it('removes temporary files of its writes left over an hour ago, and nothing else', async () => {
    const root = await freshFolder()
    await mkdir(join(root, 'notes'))
    const stale = join(root, 'notes', '.0123456789ab.crswap')
    const fresh = join(root, '.abcdef012345.crswap')
    const foreign = join(root, '.a.md.01JF.crswap')
    for (const path of [stale, fresh, foreign]) await writeFile(path, 'left by a write')
    const hoursAgo = new Date(Date.now() - 2 * 3_600_000)
    await utimes(stale, hoursAgo, hoursAgo)
    await utimes(foreign, hoursAgo, hoursAgo)
    const fs = createFolderVaultFS(createNodeDisk(), root)

    await fs.removeStaleTemporaries()

    expect(await readdir(join(root, 'notes'))).toEqual([])
    expect((await readdir(root)).sort()).toEqual(
      ['.a.md.01JF.crswap', '.abcdef012345.crswap', 'notes'].sort(),
    )
  })

  it('names its temporary files the way it later recognizes them', async () => {
    const root = await freshFolder()
    const base = createNodeDisk()
    const temporaries: string[] = []
    const disk: Disk = {
      ...base,
      async writeFile(path, bytes) {
        temporaries.push(path.slice(path.lastIndexOf(base.separator) + 1))
        await base.writeFile(path, bytes)
      },
    }
    const fs = createFolderVaultFS(disk, root)

    await fs.write('a.md', 'a')
    await fs.write('a.md', 'b')

    // At least one per write: a write whose stat came out unchanged (a coarse clock) writes again.
    expect(temporaries.length).toBeGreaterThanOrEqual(2)
    for (const name of temporaries) expect(name).toMatch(/^\.[0-9a-f]{12}\.crswap$/u)
  })

  it('leaves the files the systems keep in folders out of the vault', async () => {
    const root = await freshFolder()
    await mkdir(join(root, 'notes'))
    for (const path of [
      join(root, 'desktop.ini'),
      join(root, 'notes', 'Thumbs.db'),
      join(root, 'notes', 'Desktop.ini'),
      join(root, '.DS_Store'),
      join(root, 'notes', '.DS_Store'),
      join(root, 'notes', '.localized'),
      join(root, 'notes', '._a.md'),
    ]) {
      await writeFile(path, 'kept by the system')
    }
    await writeFile(join(root, 'notes', 'a.md'), 'a')
    const fs = createFolderVaultFS(createNodeDisk(), root)

    expect((await fs.list('', { recursive: true })).map((entry) => entry.path)).toEqual([
      'notes',
      'notes/a.md',
    ])
  })
})

// The same names in other letter case are one name on a Mac's disk (APFS, as it comes) and on
// Windows; the vault keeps them apart only by refusing the second one.
describe('folder vault, names that differ only by case', () => {
  it('renames a note to the same name in other letter case', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('notas/nota.md', 'n')

    await fs.rename('notas/nota.md', 'notas/Nota.md')
    await fs.rename('notas', 'Notas')

    expect(await readdir(root)).toEqual(['Notas'])
    expect(await readdir(join(root, 'Notas'))).toEqual(['Nota.md'])
    expect((await fs.readText('Notas/Nota.md')).text).toBe('n')
  })

  it('refuses a second note whose name differs only by case, and keeps the first', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('Nota.md', 'first')

    await expectVaultFsError(fs.write('nota.md', 'second'), 'exists')
    await fs.write('outra.md', 'other')
    await expectVaultFsError(fs.rename('outra.md', 'NOTA.md'), 'exists')

    expect((await fs.readText('Nota.md')).text).toBe('first')
    expect((await readdir(root)).sort()).toEqual(['Nota.md', 'outra.md'])
  })

  it('reports both names of a folder another program renames', async () => {
    const root = await freshFolder()
    const fs = createFolderVaultFS(createNodeDisk(), root)
    await fs.write('notes/a.md', 'a')
    const { seen, stop } = recordChanges(fs)
    await settle(150)

    await rename(join(root, 'notes'), join(root, 'arquivo'))

    await expect
      .poll(() => seen.flat(), { timeout: 3000 })
      .toEqual(expect.arrayContaining(['notes', 'arquivo']))
    stop()
  })
})
