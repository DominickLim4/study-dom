import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { pathKey } from '@/vault/paths'
import { withHooks } from '@/vault/testing/fs-helpers'
import { toggleTask } from '@/vault/tasks'
import { countReads, fullSnapshot } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexEvent, TaskIndex, VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const fast: IndexOptions = {
  settleMs: 0,
  maxSettleMs: 0,
  saveDelayMs: 0,
  retryDelayMs: 5,
  progressIntervalMs: 0,
}

type Handle = VaultIndexHandle & TaskIndex

const open: Handle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

function create(fs: VaultFS, options: IndexOptions = {}): Handle {
  const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), { ...fast, ...options })
  open.push(index)
  return index
}

async function started(fs: VaultFS, options: IndexOptions = {}): Promise<Handle> {
  const index = create(fs, options)
  await whenIdle(index)
  return index
}

async function vault(contents: Record<VaultPath, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

function record(index: VaultIndexHandle): IndexEvent[] {
  const events: IndexEvent[] = []
  index.subscribe((event) => events.push(event))
  return events
}

function gate(): { wait: Promise<void>; open: () => void } {
  let open: () => void = () => undefined
  const wait = new Promise<void>((resolve) => {
    open = resolve
  })
  return { wait, open }
}

/** A handle to the same vault with some methods replaced. */
function wrap(fs: VaultFS, overrides: Partial<VaultFS>): VaultFS {
  return {
    list: (dir, opts) => fs.list(dir, opts),
    stat: (path) => fs.stat(path),
    readText: (path) => fs.readText(path),
    readBytes: (path) => fs.readBytes(path),
    write: (path, data, opts) => fs.write(path, data, opts),
    rename: (from, to) => fs.rename(from, to),
    remove: (path) => fs.remove(path),
    watch: (listener) => fs.watch(listener),
    ...overrides,
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

async function freshSnapshot(fs: VaultFS) {
  const index = await started(fs)
  const snapshot = await fullSnapshot(index)
  index.dispose()
  return snapshot
}

describe('index: change events', () => {
  it('applies a write made after the scan and tells subscribers what changed', async () => {
    const fs = await vault({ 'a.md': 'Texto antigo.' })
    const index = await started(fs)
    const events = record(index)

    await fs.write('a.md', 'Texto novo sobre heaps.')
    await whenIdle(index)

    expect((await index.search('heaps')).map((hit) => hit.path)).toEqual(['a.md'])
    expect(events.at(-1)).toEqual({
      changed: ['a.md'],
      status: { phase: 'ready', indexed: 1, total: 1 },
    })
  })

  it('reports a task ticked in a note as a change of that note, and lists it ticked', async () => {
    const fs = await vault({ 'a.md': '- [ ] estudar\n- [ ] revisar\n', 'b.md': 'Outra.' })
    const index = await started(fs)
    const events = record(index)
    const [, second] = await index.tasks()
    if (second === undefined) throw new Error('no task')

    const result = await toggleTask(fs, second, true, new Date(2026, 11, 1))
    await whenIdle(index)

    expect(result).toMatchObject({ status: 'saved', line: 1 })
    expect(events.at(-1)?.changed).toEqual(['a.md'])
    expect((await index.tasks()).map((task) => [task.text, task.checked, task.done])).toEqual([
      ['estudar', false, undefined],
      ['revisar', true, '2026-12-01'],
    ])
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('reads a note once for a burst of writes to it', async () => {
    const fs = await vault({ 'a.md': 'v0' })
    const counted = countReads(fs)
    const index = await started(counted.fs, { settleMs: 20, maxSettleMs: 500 })
    counted.reads.length = 0

    for (let version = 1; version <= 10; version++)
      await fs.write('a.md', `versão ${String(version)}`)
    await whenIdle(index)

    expect(counted.reads).toEqual(['a.md'])
    expect((await index.search('versão')).map((hit) => hit.snippet)).toEqual(['versão 10'])
  })

  it('applies what changed while the first scan was running', async () => {
    const fs = await vault({ 'a.md': 'primeira', 'b.md': 'segunda' })
    let once = true
    const hooked = withHooks(fs, {
      beforeRead: async (path) => {
        if (path !== 'a.md' || !once) return
        once = false
        await fs.write('b.md', 'segunda editada durante a leitura')
        await fs.write('c.md', 'terceira criada durante a leitura')
        await fs.remove('a.md')
      },
    })
    const index = await started(hooked)

    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
    expect((await index.notes()).map((note) => note.path)).toEqual(['b.md', 'c.md'])
  })

  it('never lets a slow read of an old version overwrite a newer one', async () => {
    const fs = await vault({ 'a.md': 'versão antiga' })
    const release = gate()
    let holdNext = false
    const slow = wrap(fs, {
      readText: async (path) => {
        const read = await fs.readText(path)
        if (holdNext) {
          holdNext = false
          await release.wait
        }
        return read
      },
    })
    const index = await started(slow)

    holdNext = true
    await fs.write('a.md', 'versão do meio')
    await tick()
    // The read of 'versão do meio' is held; meanwhile the note changes again.
    await fs.write('a.md', 'versão final')
    await tick()
    release.open()
    await whenIdle(index)

    expect((await index.search('versão')).map((hit) => hit.snippet)).toEqual(['versão final'])
    expect(await index.note('a.md')).toMatchObject({ size: (await fs.stat('a.md'))?.size })
  })

  it('follows a folder rename, reading only the notes that moved', async () => {
    const fs = await vault({
      'notes/A.md': 'Ver [[B]].',
      'notes/B.md': 'Nota B.',
      'outra/C.md': 'Ver [[notes/B]].',
    })
    const counted = countReads(fs)
    const index = await started(counted.fs)
    counted.reads.length = 0

    await fs.rename('notes', 'estudos')
    await whenIdle(index)

    expect(counted.reads.sort()).toEqual(['estudos/A.md', 'estudos/B.md'])
    expect(await index.resolveLink('B', 'estudos/A.md')).toBe('estudos/B.md')
    expect(await index.resolveLink('notes/B', 'outra/C.md')).toBeNull()
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('handles a rename that changes only case on storage that looks names up ignoring case', async () => {
    const fs = await vault({ 'notes/grafos.md': 'Sobre grafos.', 'ref.md': '[[grafos]]' })
    // Like WebKit on macOS: lookups ignore case, listings tell the real spelling.
    const insensitive = wrap(fs, {
      stat: async (path) => {
        const exact = await fs.stat(path)
        if (exact !== null) return exact
        const siblings = await fs.list(path.split('/').slice(0, -1).join('/')).catch(() => [])
        const twin = siblings.find((entry) => pathKey(entry.path) === pathKey(path))
        return twin === undefined ? null : { size: twin.size, mtime: twin.mtime }
      },
    })
    const index = await started(insensitive)

    await fs.rename('notes/grafos.md', 'notes/Grafos.md')
    await whenIdle(index)

    expect((await index.tree()).map((entry) => entry.path)).toEqual([
      'notes',
      'notes/Grafos.md',
      'ref.md',
    ])
    expect(await index.resolveLink('grafos', 'ref.md')).toBe('notes/Grafos.md')
  })
})

describe('index: links that depend on other files', () => {
  it('resolves a link once its target is created, and reports both notes as changed', async () => {
    const fs = await vault({ 'notes/A.md': 'Ver [[Heaps]].' })
    const index = await started(fs)
    expect((await index.note('notes/A.md'))?.links[0]?.resolved).toBeNull()
    const events = record(index)

    await fs.write('notes/Heaps.md', 'Heaps binários.')
    await whenIdle(index)

    expect((await index.note('notes/A.md'))?.links[0]).toMatchObject({
      resolved: 'notes/Heaps.md',
      ambiguous: false,
    })
    expect(await index.backlinks('notes/Heaps.md')).toEqual([
      { from: 'notes/A.md', title: 'A', context: 'Ver Heaps.', mention: { start: 4, end: 9 } },
    ])
    expect(events.at(-1)?.changed).toEqual(['notes/A.md', 'notes/Heaps.md'])
  })

  it('marks a link ambiguous when a second file takes the name, keeping the shallowest', async () => {
    const fs = await vault({ 'A.md': 'Ver [[Heaps]].', 'notes/Heaps.md': 'Primeira.' })
    const index = await started(fs)
    const events = record(index)

    await fs.write('arquivo/velho/Heaps.md', 'Segunda, mais funda.')
    await whenIdle(index)

    expect((await index.note('A.md'))?.links[0]).toMatchObject({
      resolved: 'notes/Heaps.md',
      ambiguous: true,
    })
    expect(events.at(-1)?.changed).toContain('A.md')
    expect(await index.backlinks('arquivo/velho/Heaps.md')).toEqual([])
  })

  it('leaves a link unresolved when its target is deleted, and drops the backlink', async () => {
    const fs = await vault({ 'A.md': 'Ver [[Heaps]] e [[Heaps|de novo]].', 'Heaps.md': 'Heaps.' })
    const index = await started(fs)
    expect(await index.backlinks('Heaps.md')).toHaveLength(2)
    const events = record(index)

    await fs.remove('Heaps.md')
    await whenIdle(index)

    expect((await index.note('A.md'))?.links.map((link) => link.resolved)).toEqual([null, null])
    expect(await index.backlinks('Heaps.md')).toEqual([])
    expect(events.at(-1)?.changed).toEqual(['A.md', 'Heaps.md'])
  })

  it('updates backlink contexts when the linking note is edited', async () => {
    const fs = await vault({ 'A.md': 'Antes [[B]].', 'B.md': 'B.' })
    const index = await started(fs)
    const events = record(index)

    await fs.write('A.md', 'Depois [[B]].')
    await whenIdle(index)

    expect((await index.backlinks('B.md')).map((link) => link.context)).toEqual(['Depois B.'])
    expect(events.at(-1)?.changed).toEqual(['A.md', 'B.md'])
  })

  it('does not count links from a note to itself as backlinks', async () => {
    const fs = await vault({ 'A.md': '# Seção\nVer [[#Seção]] e [[A]].' })
    const index = await started(fs)

    expect((await index.note('A.md'))?.links.map((link) => link.resolved)).toEqual(['A.md', 'A.md'])
    expect(await index.backlinks('A.md')).toEqual([])
    expect(await index.resolveLink('', 'A.md')).toBe('A.md')
  })
})

describe('index: status while scanning', () => {
  it('answers tree() once listed, other queries once read, and reports progress', async () => {
    const fs = await vault({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' })
    const release = gate()
    const held = withHooks(fs, { beforeRead: () => release.wait })
    const index = create(held)
    const events = record(index)

    expect((await index.tree()).map((entry) => entry.path)).toEqual(['a.md', 'b.md', 'c.md'])
    expect(await index.status()).toEqual({ phase: 'scanning', indexed: 0, total: 3 })
    let notesAnswered = false
    const notes = index.notes().then((list) => {
      notesAnswered = true
      return list
    })
    await tick()
    expect(notesAnswered).toBe(false)

    release.open()
    expect(await notes).toHaveLength(3)
    await whenIdle(index)
    const phases = events.map(
      ({ status }) => `${status.phase} ${String(status.indexed)}/${String(status.total)}`,
    )
    expect(phases).toEqual([
      'scanning 0/0',
      'scanning 0/3',
      'scanning 1/3',
      'scanning 2/3',
      'scanning 3/3',
      'ready 3/3',
    ])
    expect(events.at(-1)?.changed).toEqual([''])
  })
})

describe('index: failures', () => {
  it('reports a replaced vault as unavailable and stops answering', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('no vault')
    await fs.write('a.md', 'a')
    const index = await started(fs)
    const events = record(index)

    const staged = await platform.stageVault()
    await staged.commit()
    await whenIdle(index)

    expect(await index.status()).toMatchObject({ phase: 'error', errorCode: 'unavailable' })
    expect(events.at(-1)).toMatchObject({ changed: [''], status: { phase: 'error' } })
    await expectVaultFsError(index.notes(), 'unavailable')
    await expectVaultFsError(index.tree(), 'unavailable')
    await expectVaultFsError(index.rebuild(), 'unavailable')
  })

  it('shows an error while changes cannot be applied, and recovers by trying again', async () => {
    const fs = await vault({ 'a.md': 'a' })
    let failures = 2
    const flaky = wrap(fs, {
      stat: async (path) => {
        if (path === 'b.md' && failures > 0) {
          failures--
          throw new VaultFsError('io', path, { detail: 'falha passageira' })
        }
        return fs.stat(path)
      },
    })
    const index = await started(flaky)
    const events = record(index)

    await fs.write('b.md', 'b')
    await expect.poll(() => failures).toBe(0)
    await whenIdle(index)
    await expect.poll(async () => (await index.status()).phase).toBe('ready')

    expect(events.some((event) => event.status.errorCode === 'io')).toBe(true)
    expect((await index.notes()).map((note) => note.path)).toEqual(['a.md', 'b.md'])
  })

  it('finishes the work of a batch that failed halfway when it is tried again', async () => {
    const fs = await vault({ 'A.md': 'Ver [[x]].', 'y.md': 'Antes.' })
    let failures = 0
    const flaky = wrap(fs, {
      stat: async (path) => {
        if (path === 'y.md' && failures > 0) {
          failures--
          throw new VaultFsError('io', path, { detail: 'falha passageira' })
        }
        return fs.stat(path)
      },
    })
    const index = await started(flaky, { settleMs: 20 })
    const events = record(index)
    failures = 1

    await fs.write('x.md', 'Alvo.')
    await fs.write('y.md', 'Depois.')
    await expect.poll(() => failures).toBe(0)
    await expect.poll(async () => (await index.status()).phase).toBe('ready')
    await whenIdle(index)

    expect((await index.note('A.md'))?.links[0]?.resolved).toBe('x.md')
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
    const reported = new Set(events.flatMap((event) => event.changed))
    for (const path of ['A.md', 'x.md', 'y.md']) expect(reported).toContain(path)
  })

  it('rejects queries while the first scan fails, then answers once a retry works', async () => {
    const fs = await vault({ 'a.md': 'a' })
    let failing = true
    const flaky = wrap(fs, {
      list: async (dir, opts) => {
        if (failing) throw new VaultFsError('io', dir, { detail: 'ainda não' })
        return fs.list(dir, opts)
      },
    })
    const index = create(flaky, { retryDelayMs: 20 })

    await expectVaultFsError(index.notes(), 'io')
    await expectVaultFsError(index.tree(), 'io')
    expect(await index.status()).toMatchObject({ phase: 'error', errorCode: 'io' })

    failing = false
    await expect.poll(async () => (await index.status()).phase).toBe('ready')
    expect(await index.notes()).toHaveLength(1)
  })

  it('rejects what is pending on dispose and goes quiet', async () => {
    const fs = await vault({ 'a.md': 'a' })
    const release = gate()
    const index = create(withHooks(fs, { beforeRead: () => release.wait }))
    const events = record(index)
    const pending = index.notes()
    const rebuilding = index.rebuild()
    await tick()

    index.dispose()
    release.open()

    await expectVaultFsError(pending, 'unavailable')
    await expectVaultFsError(rebuilding, 'unavailable')
    await expectVaultFsError(index.search('a'), 'unavailable')
    const seen = events.length
    await fs.write('b.md', 'b')
    await tick()
    expect(events.length).toBe(seen)
    index.dispose()
  })

  it('lets one failing subscriber not stop the others', async () => {
    const fs = await vault({ 'a.md': 'a' })
    const index = await started(fs)
    const reported: unknown[] = []
    vi.stubGlobal('reportError', (error: unknown) => reported.push(error))
    try {
      index.subscribe(() => {
        throw new Error('assinante quebrado')
      })
      const events = record(index)
      const unsubscribe = index.subscribe(() => undefined)
      unsubscribe()
      await fs.write('b.md', 'b')
      await whenIdle(index)
      await tick()
      expect(events.length).toBeGreaterThan(0)
      expect(reported).toHaveLength(events.length)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
