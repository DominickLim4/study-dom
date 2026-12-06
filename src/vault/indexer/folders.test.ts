import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { renameEntry } from '@/vault/files'
import {
  FOLDER_APPEARANCE_LIMITS,
  folderAppearancePath,
  writeFolderAppearance,
} from '@/vault/folder-appearance'
import { moveToTrash } from '@/vault/trash'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexEvent, TreeEntry, VaultIndexHandle } from './types'

// Z3: a folder's appearance file follows the folder, and is never a note or a file of the tree.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const fast: IndexOptions = {
  settleMs: 0,
  maxSettleMs: 0,
  saveDelayMs: 0,
  retryDelayMs: 5,
  progressIntervalMs: 0,
}

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function vault(contents: Record<VaultPath, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

async function start(fs: VaultFS): Promise<VaultIndexHandle> {
  const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), fast)
  open.push(index)
  await whenIdle(index)
  return index
}

/** Waits until the index has applied the changes made so far. */
async function settled(index: VaultIndexHandle): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
  await whenIdle(index)
}

function dir(tree: TreeEntry[], path: VaultPath): TreeEntry | undefined {
  return tree.find((entry) => entry.path === path && entry.kind === 'dir')
}

const appearance = JSON.stringify({ icon: 'sigma', color: 'purple' })

describe('folder appearance in the index', () => {
  it('is never listed as a file, a note, a link target or a search result', async () => {
    const fs = await vault({
      'notes/Cálculo/Limites.md': '# Limites\n\n[[.folder.json]] folder\n',
      'notes/Cálculo/.folder.json': appearance,
    })
    const index = await start(fs)
    const tree = await index.tree()
    expect(tree.map((entry) => entry.path)).toEqual([
      'notes',
      'notes/Cálculo',
      'notes/Cálculo/Limites.md',
    ])
    expect((await index.notes()).map((note) => note.path)).toEqual(['notes/Cálculo/Limites.md'])
    expect(await index.resolveLink('.folder.json', 'notes/Cálculo/Limites.md')).toBeNull()
    expect((await index.search('folder')).map((hit) => hit.path)).toEqual([
      'notes/Cálculo/Limites.md',
    ])
  })

  it('is not listed at the root either, where it means nothing', async () => {
    const fs = await vault({
      '.folder.json': appearance,
      'notes/Limites.md': '',
    })
    const index = await start(fs)
    expect((await index.tree()).map((entry) => entry.path)).toEqual(['notes', 'notes/Limites.md'])

    // Nor once written later, as another device's sync would.
    await fs.write('.folder.json', JSON.stringify({ icon: 'atom' }))
    await fs.remove('.folder.json')
    await fs.write('.folder.json', appearance)
    await settled(index)
    expect((await index.tree()).map((entry) => entry.path)).toEqual(['notes', 'notes/Limites.md'])
    expect((await index.notes()).map((note) => note.path)).toEqual(['notes/Limites.md'])
  })

  it("is on the folder's tree entry, and absent where there is none or it is the default", async () => {
    const fs = await vault({
      'notes/Cálculo/Limites.md': '',
      'notes/Cálculo/.folder.json': appearance,
      'notes/Física/Ondas.md': '',
      'notes/Química/.folder.json': '{ cortado',
      'notes/Química/Ácidos.md': '',
      'notes/Biologia/.folder.json': JSON.stringify({ icon: 'Not Valid', color: 'pink' }),
    })
    const tree = await (await start(fs)).tree()
    expect(dir(tree, 'notes/Cálculo')?.appearance).toEqual({ icon: 'sigma', color: 'purple' })
    expect(dir(tree, 'notes/Física')).not.toHaveProperty('appearance')
    expect(dir(tree, 'notes/Química')).not.toHaveProperty('appearance')
    // A folder that holds nothing but its appearance is still a folder of the tree.
    expect(dir(tree, 'notes/Biologia')).toBeDefined()
    expect(dir(tree, 'notes/Biologia')).not.toHaveProperty('appearance')
  })

  it('shows the tree on opening before reading the appearance files, then their colours', async () => {
    const contents: Record<VaultPath, string> = {}
    for (let at = 0; at < 300; at++) {
      contents[`notes/Pasta ${String(at)}/Nota.md`] = ''
      contents[`notes/Pasta ${String(at)}/.folder.json`] = appearance
    }
    const fs = await vault(contents)
    // The appearance files answer only when let through.
    let letThrough: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      letThrough = resolve
    })
    let looksRead = 0
    const held: VaultFS = {
      list: (path, opts) => fs.list(path, opts),
      readBytes: (path) => fs.readBytes(path),
      stat: (path) => fs.stat(path),
      write: (path, data, opts) => fs.write(path, data, opts),
      rename: (from, to) => fs.rename(from, to),
      remove: (path) => fs.remove(path),
      watch: (onChange) => fs.watch(onChange),
      readText: async (path) => {
        if (path.endsWith('/.folder.json')) {
          await gate
          looksRead++
        }
        return fs.readText(path)
      },
    }
    const index = createIndex(held, VAULT_ID, createMemoryIndexCache(), fast)
    open.push(index)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))

    const first = await Promise.race([
      index.tree(),
      new Promise<null>((resolve) =>
        setTimeout(() => {
          resolve(null)
        }, 2000),
      ),
    ])
    expect(first).not.toBeNull()
    expect(looksRead).toBe(0)
    expect(dir(first ?? [], 'notes/Pasta 7')).toBeDefined()
    expect(dir(first ?? [], 'notes/Pasta 7')).not.toHaveProperty('appearance')

    letThrough()
    await whenIdle(index)
    expect(looksRead).toBe(300)
    const tree = await index.tree()
    expect(tree.filter((entry) => entry.appearance !== undefined)).toHaveLength(300)
    // The screens showing the tree are told which folders changed.
    expect(events.some((event) => event.changed.includes('notes/Pasta 7'))).toBe(true)
  })

  it('ignores a file too large to be one', async () => {
    const fs = await vault({
      'notes/A/.folder.json': JSON.stringify({
        icon: 'book',
        pad: 'x'.repeat(FOLDER_APPEARANCE_LIMITS.fileBytes),
      }),
    })
    expect(dir(await (await start(fs)).tree(), 'notes/A')).not.toHaveProperty('appearance')
  })

  it('follows a change to the file and reports the folder as changed', async () => {
    const fs = await vault({ 'notes/Cálculo/Limites.md': '' })
    const index = await start(fs)
    const events: IndexEvent[] = []
    const stop = index.subscribe((event) => events.push(event))
    await writeFolderAppearance(fs, 'notes/Cálculo', { icon: 'sigma' })
    await settled(index)
    expect(dir(await index.tree(), 'notes/Cálculo')?.appearance).toEqual({
      icon: 'sigma',
      color: null,
    })
    expect(events.some((event) => event.changed.includes('notes/Cálculo'))).toBe(true)

    await writeFolderAppearance(fs, 'notes/Cálculo', { color: 'teal' })
    await settled(index)
    expect(dir(await index.tree(), 'notes/Cálculo')?.appearance).toEqual({
      icon: 'sigma',
      color: 'teal',
    })

    await fs.remove(folderAppearancePath('notes/Cálculo'))
    await settled(index)
    expect(dir(await index.tree(), 'notes/Cálculo')).not.toHaveProperty('appearance')
    stop()
  })

  it('moves with the folder on rename and move, and leaves with it to the trash', async () => {
    const fs = await vault({
      'notes/Cálculo/Limites.md': '',
      'notes/Cálculo/.folder.json': appearance,
    })
    const index = await start(fs)
    await renameEntry(fs, 'notes/Cálculo', 'notes/Faculdade/Cálculo I')
    await settled(index)
    let tree = await index.tree()
    expect(dir(tree, 'notes/Cálculo')).toBeUndefined()
    expect(dir(tree, 'notes/Faculdade/Cálculo I')?.appearance).toEqual({
      icon: 'sigma',
      color: 'purple',
    })
    await moveToTrash(fs, 'notes/Faculdade')
    await settled(index)
    tree = await index.tree()
    expect(tree.some((entry) => entry.path.startsWith('notes/Faculdade'))).toBe(false)
  })

  it('answers after changes exactly as an index built from scratch', async () => {
    const fs = await vault({
      'notes/A/x.md': '',
      'notes/B/.folder.json': JSON.stringify({ icon: 'b' }),
      'notes/B/y.md': '',
    })
    const index = await start(fs)
    await writeFolderAppearance(fs, 'notes/A', { icon: 'a', color: 'red' })
    await renameEntry(fs, 'notes/B', 'notes/A/B')
    await writeFolderAppearance(fs, 'notes/A/B', { color: 'blue' })
    await settled(index)
    const fresh = await start(fs)
    expect(await index.tree()).toEqual(await fresh.tree())
  })
})
