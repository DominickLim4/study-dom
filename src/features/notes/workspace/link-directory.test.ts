import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import {
  createIndex,
  createMemoryIndexCache,
  whenIdle,
  type IndexEvent,
  type VaultIndex,
  type VaultIndexHandle,
} from '@/vault'
import { LinkDirectory } from './link-directory'

const disposers: (() => void)[] = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
})

async function directoryOver(files: Record<string, string>) {
  const fs = createMemoryVaultFS()
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  const index: VaultIndexHandle = createIndex(fs, 'vault', createMemoryIndexCache())
  const directory = new LinkDirectory({ index: () => index, subscribeIndex: () => () => undefined })
  disposers.push(() => {
    directory.dispose()
    index.dispose()
  })
  await whenIdle(index)
  await vi.waitFor(() => {
    expect(directory.loaded).toBe(true)
  })
  return { fs, index, directory }
}

describe('link text and resolution', () => {
  it('links by name when the name is unique, and by path when it is not', async () => {
    const { directory } = await directoryOver({
      'notes/Grafos.md': 'x',
      'notes/estruturas/Heap.md': 'x',
      'notes/a/Árvore.md': 'x',
      'notes/b/Árvore.md': 'x',
    })

    expect(directory.linkTextFor('notes/Grafos.md', 'notes/x.md')).toBe('Grafos')
    expect(directory.linkTextFor('notes/estruturas/Heap.md', 'notes/x.md')).toBe('Heap')
    expect(directory.linkTextFor('notes/a/Árvore.md', 'notes/x.md')).toBe('notes/a/Árvore')
    expect(directory.linkTextFor('notes/b/Árvore.md', 'notes/x.md')).toBe('notes/b/Árvore')
    expect(directory.resolve('notes/b/Árvore', 'notes/x.md')).toEqual({
      path: 'notes/b/Árvore.md',
      ambiguous: false,
    })
    expect(directory.resolve('Árvore', 'notes/x.md')?.ambiguous).toBe(true)
    expect(directory.resolve('Nada', 'notes/x.md')).toBeNull()
  })

  it('uses the path when another file takes the name first', async () => {
    const { directory } = await directoryOver({
      'notes/Grafos.md': 'x',
      'Grafos.md': 'x',
    })
    expect(directory.linkTextFor('notes/Grafos.md', 'x.md')).toBe('notes/Grafos')
    expect(directory.resolve(directory.linkTextFor('notes/Grafos.md', 'x.md'), 'x.md')?.path).toBe(
      'notes/Grafos.md',
    )
  })

  it('links a file the index has not seen yet by its name, unless the name is taken', async () => {
    const { directory } = await directoryOver({ 'notes/Grafos.md': 'x', 'outra/foto.png': 'x' })

    expect(directory.linkTextFor('attachments/diagrama.png', 'notes/Grafos.md')).toBe(
      'diagrama.png',
    )
    expect(directory.linkTextFor('attachments/foto.png', 'notes/Grafos.md')).toBe(
      'attachments/foto.png',
    )
  })

  it('suggests notes by title, ignoring case and accents, and recent notes for no query', async () => {
    const { directory, fs } = await directoryOver({
      'notes/Árvore AVL.md': 'x',
      'notes/Grafos.md': 'x',
      'notes/Busca em grafos.md': 'x',
      'attachments/grafo.png': 'png',
    })
    await fs.write('notes/Grafos.md', 'mais novo')
    await vi.waitFor(() => {
      expect(directory.suggest('', 'notes/x.md')[0]?.title).toBe('Grafos')
    })

    expect(directory.suggest('arvore', 'notes/x.md').map((item) => item.title)).toEqual([
      'Árvore AVL',
    ])
    expect(directory.suggest('graf', 'notes/x.md').map((item) => item.title)).toEqual([
      'Grafos',
      'Busca em grafos',
    ])
    expect(directory.suggest('graf', 'notes/Grafos.md').map((item) => item.title)).toEqual([
      'Busca em grafos',
    ])
    expect(directory.suggest('graf', 'notes/x.md')[0]).toEqual({
      path: 'notes/Grafos.md',
      title: 'Grafos',
      folder: 'notes',
      text: 'Grafos',
    })
  })

  it('waits for its first answer, or gives up after a while', async () => {
    const { directory } = await directoryOver({ 'notes/a.md': 'x' })
    await directory.whenLoaded()
    const never = new LinkDirectory({ index: () => null, subscribeIndex: () => () => undefined })
    const started = Date.now()
    await never.whenLoaded(30)
    expect(Date.now() - started).toBeGreaterThanOrEqual(25)
    expect(never.loaded).toBe(false)
    never.dispose()
  })

  it('tells its listeners when the vault changes', async () => {
    const { directory, fs } = await directoryOver({ 'notes/a.md': 'x' })
    const heard = vi.fn()
    directory.subscribe(heard)

    await fs.write('notes/Nova.md', 'x')

    await vi.waitFor(() => {
      expect(directory.resolve('Nova', 'x.md')?.path).toBe('notes/Nova.md')
    })
    expect(heard).toHaveBeenCalled()
  })
})

describe('following the index', () => {
  it('reads again for a change and when a scan ends, never for its progress', async () => {
    const listeners = new Set<(event: IndexEvent) => void>()
    let reads = 0
    const index = {
      tree: () => {
        reads++
        return Promise.resolve([])
      },
      notes: () => Promise.resolve([]),
      noteList: () => Promise.resolve([]),
      subscribe: (listener: (event: IndexEvent) => void) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    } as unknown as VaultIndex
    const send = (event: IndexEvent) => {
      for (const listener of [...listeners]) listener(event)
    }
    const directory = new LinkDirectory({
      index: () => index,
      subscribeIndex: () => () => undefined,
    })
    disposers.push(() => {
      directory.dispose()
    })
    await vi.waitFor(() => {
      expect(directory.loaded).toBe(true)
    })
    expect(reads).toBe(1)

    for (let at = 1; at <= 5; at++) {
      send({ changed: [], status: { phase: 'scanning', indexed: at, total: 5 } })
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(reads).toBe(1)

    send({ changed: [''], status: { phase: 'ready', indexed: 5, total: 5 } })
    await vi.waitFor(() => {
      expect(reads).toBe(2)
    })
    send({ changed: ['notes/a.md'], status: { phase: 'ready', indexed: 5, total: 5 } })
    await vi.waitFor(() => {
      expect(reads).toBe(3)
    })
  })
})
