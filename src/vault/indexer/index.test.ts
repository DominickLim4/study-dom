import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { withHooks } from '@/vault/testing/fs-helpers'
import { countReads, fullSnapshot, readOnly } from '@/vault/testing/index-helpers'
import { compose, pick, seededRandom } from '@/vault/testing/random'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import { INDEX_VERSION, MAX_TASKS, analyzeNote } from './record'
import type { IndexCache, StoredIndex, TaskIndex, VaultIndexHandle } from './types'

// G4: the index is derived data. It must never be stale, never be trusted over the files, and
// never break on what it finds in the vault or in its cache.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const OTHER_VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K7'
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

async function vault(contents: Record<VaultPath, string | Uint8Array>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

async function start(
  fs: VaultFS,
  cache: IndexCache = createMemoryIndexCache(),
  options: IndexOptions & { vaultId?: string } = {},
): Promise<Handle> {
  const index = createIndex(fs, options.vaultId ?? VAULT_ID, cache, { ...fast, ...options })
  open.push(index)
  await whenIdle(index)
  return index
}

/** What a brand-new index (no cache) answers for the vault as it is now. */
async function freshSnapshot(fs: VaultFS, options: IndexOptions = {}) {
  const index = await start(fs, createMemoryIndexCache(), options)
  const snapshot = await fullSnapshot(index)
  index.dispose()
  return snapshot
}

function sample(): Promise<VaultFS> {
  return vault({
    '.studydom/vault.json': '{}',
    '.studydom/trash/01JE/files/velha.md': 'Nota apagada sobre [[Grafos]] #lixo',
    'notes/Grafos.md': [
      '---',
      'id: 01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      'created: 2026-12-01T10:00:00.000Z',
      'tags: [estudo]',
      '---',
      '# Grafos',
      '',
      '## Busca',
      'Busca em largura sobre [[Árvores|árvores]] e [[Filas]]. #algoritmos',
      '',
    ].join('\n'),
    'notes/Árvores.md': '# Árvores\n\nVer [[Grafos#Busca]] e ![[diagrama.excalidraw]].\n',
    'notes/vazia/.keep': '',
    'daily/2026-12-01.md': [
      'Estudei [[Grafos]] hoje. #diario',
      '- [ ] revisar [[Árvores]] @due(2026-12-03) @priority(high)',
      '  - [x] ler o capítulo @done(2026-12-01)',
      '```',
      '- [ ] não é tarefa',
      '```',
      '',
    ].join('\n'),
    'attachments/diagrama.excalidraw': '{}',
  })
}

const SAMPLE_NOTES = ['daily/2026-12-01.md', 'notes/Grafos.md', 'notes/Árvores.md']

describe('index: what a scan finds', () => {
  it('indexes a vault from scratch, leaving .studydom and folder placeholders out', async () => {
    const index = await start(await sample())

    expect((await index.tree()).map((entry) => `${entry.kind} ${entry.path}`)).toEqual([
      'dir attachments',
      'file attachments/diagrama.excalidraw',
      'dir daily',
      'file daily/2026-12-01.md',
      'dir notes',
      'file notes/Grafos.md',
      'dir notes/vazia',
      'file notes/Árvores.md',
    ])
    expect(await index.status()).toEqual({ phase: 'ready', indexed: 3, total: 3 })
    expect(await index.note('notes/Grafos.md')).toMatchObject({
      path: 'notes/Grafos.md',
      title: 'Grafos',
      id: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      created: '2026-12-01T10:00:00.000Z',
      tags: ['estudo', 'algoritmos'],
      headings: [
        { level: 1, text: 'Grafos' },
        { level: 2, text: 'Busca' },
      ],
      links: [
        { target: 'Árvores', embed: false, resolved: 'notes/Árvores.md', ambiguous: false },
        { target: 'Filas', embed: false, resolved: null, ambiguous: false },
      ],
    })
    expect(await index.backlinks('notes/Grafos.md')).toEqual([
      {
        from: 'daily/2026-12-01.md',
        title: '2026-12-01',
        context: 'Estudei Grafos hoje. #diario',
        mention: { start: 8, end: 14 },
      },
      {
        from: 'notes/Árvores.md',
        title: 'Árvores',
        context: 'Ver Grafos > Busca e diagrama.excalidraw.',
        mention: { start: 4, end: 18 },
      },
    ])
    expect(await index.backlinks('attachments/diagrama.excalidraw')).toHaveLength(1)
    expect(await index.search('lixo')).toEqual([])
    expect(await index.note('.studydom/trash/01JE/files/velha.md')).toBeNull()
  })

  it('lists every task with its note, by note path then line, skipping code', async () => {
    const fs = await sample()
    await fs.write('A.md', '- [ ] primeira nota em ordem\n')
    await fs.write('notes/Árvores.md', '# Árvores\n\n- [ ] estudar\n- [x] feito\n')
    const index = await start(fs)
    const daily = await fs.stat('daily/2026-12-01.md')

    const tasks = await index.tasks()

    expect(tasks.map((task) => `${task.path}:${String(task.line)} ${task.text}`)).toEqual([
      'A.md:0 primeira nota em ordem',
      'daily/2026-12-01.md:1 revisar [[Árvores]]',
      'daily/2026-12-01.md:2 ler o capítulo',
      'notes/Árvores.md:2 estudar',
      'notes/Árvores.md:3 feito',
    ])
    expect(tasks[1]).toEqual({
      path: 'daily/2026-12-01.md',
      title: '2026-12-01',
      stat: daily,
      line: 1,
      raw: '- [ ] revisar [[Árvores]] @due(2026-12-03) @priority(high)',
      checked: false,
      text: 'revisar [[Árvores]]',
      due: '2026-12-03',
      priority: 'high',
      depth: 0,
    })
    expect(tasks[2]).toMatchObject({ checked: true, done: '2026-12-01', depth: 1 })
  })

  it('lists no task of a note it could not read or that is too large', async () => {
    const fs = await vault({
      'pequena.md': '- [ ] lida',
      'enorme.md': '- [ ] tarefa\n'.repeat(20),
    })
    await fs.write('binária.md', Uint8Array.of(0xff, 0xfe))
    const index = await start(fs, createMemoryIndexCache(), { maxIndexedBytes: 100 })

    expect((await index.tasks()).map((task) => task.path)).toEqual(['pequena.md'])
  })

  it('keeps at most MAX_TASKS tasks of one note', async () => {
    const fs = await vault({ 'muitas.md': '- [ ] t\n'.repeat(MAX_TASKS + 10) })
    const index = await start(fs)
    const tasks = await index.tasks()
    expect(tasks).toHaveLength(MAX_TASKS)
    expect(tasks.at(-1)?.line).toBe(MAX_TASKS - 1)
  })

  it('tells which notes share an id, without keying anything by it', async () => {
    const fs = await sample()
    const original = (await fs.readText('notes/Grafos.md')).text
    await fs.write('notes/Grafos (conflito 2026-12-01 1010).md', original)
    const index = await start(fs)

    expect((await index.byId('01JE5Z1AXRQ2N4V6B8D0F2H4K6')).map((note) => note.path)).toEqual([
      'notes/Grafos (conflito 2026-12-01 1010).md',
      'notes/Grafos.md',
    ])
    expect(await index.byId('sem-dono')).toEqual([])
    expect(await index.notes()).toHaveLength(4)
  })

  it('keeps a note that fails to read in the tree, reports it, and indexes the rest', async () => {
    const fs = await sample()
    const failing = withHooks(fs, {
      beforeRead: (path) => {
        if (path === 'notes/Árvores.md') throw new VaultFsError('io', path, { detail: 'disco' })
      },
    })
    const cache = createMemoryIndexCache()
    const index = await start(failing, cache)

    expect((await index.tree()).some((entry) => entry.path === 'notes/Árvores.md')).toBe(true)
    expect(await index.note('notes/Árvores.md')).toMatchObject({
      title: 'Árvores',
      tags: [],
      links: [],
      issue: { code: 'unreadable', message: expect.stringContaining('disco') as unknown },
    })
    expect((await index.search('largura')).map((hit) => hit.path)).toEqual(['notes/Grafos.md'])
    expect((await index.search('árvores')).map((hit) => hit.path)).toContain('notes/Árvores.md')
    expect(await index.status()).toMatchObject({ phase: 'ready' })
    index.dispose()

    // Not cached as a failure: the next open tries that note again, and only that note.
    const counted = countReads(fs)
    const reopened = await start(counted.fs, cache)
    expect(counted.reads).toEqual(['notes/Árvores.md'])
    expect(await reopened.note('notes/Árvores.md')).not.toHaveProperty('issue')
  })

  it('lists every note lean: path, title, change time, and marker and issue when it has them', async () => {
    const index = await start(
      await vault({
        'notes/b.md': '---\nmarker: alta\ntags: [x]\n---\n# B\n\nVer [[a]]. #y\n',
        'notes/a.md': '# A\n\n## Seção\n',
        'notes/ruim.md': '---\nid: [sem fechar\n---\nCorpo.\n',
      }),
    )
    const notes = await index.notes()

    const listed = await index.noteList()

    expect(listed).toEqual(
      notes.map(({ path, title, mtime, marker, issue }) => ({
        path,
        title,
        mtime,
        ...(marker === undefined ? {} : { marker }),
        ...(issue === undefined ? {} : { issue }),
      })),
    )
    expect(listed.map((note) => note.path)).toEqual(['notes/a.md', 'notes/b.md', 'notes/ruim.md'])
    expect(listed[1]).toMatchObject({ title: 'b', marker: { importance: 'alta' } })
    expect(listed[2]).toMatchObject({ issue: { code: 'frontmatter' } })
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual(['mtime', 'path', 'title'])
  })

  it('reports a note that is not UTF-8 text', async () => {
    const fs = await sample()
    await fs.write('notes/binário.md', Uint8Array.of(0xff, 0xfe, 0x00, 0x41))
    const index = await start(fs)

    expect(await index.note('notes/binário.md')).toMatchObject({
      issue: { code: 'unreadable' },
    })
    expect(await index.notes()).toHaveLength(4)
  })

  it('reports frontmatter it cannot read and still indexes the body', async () => {
    const fs = await vault({
      'quebrada.md': '---\nid: [sem fechar\n---\nCorpo legível sobre heaps.\n',
      'lista.md': '---\n- a\n- b\n---\nOutro corpo sobre heaps.\n',
      'tipos.md': '---\nid: 42\ncreated: [x]\ntags: {a: b}\n---\nTerceiro sobre heaps.\n',
    })
    const index = await start(fs)

    expect(await index.note('quebrada.md')).toMatchObject({ issue: { code: 'frontmatter' } })
    expect(await index.note('lista.md')).toMatchObject({ issue: { code: 'frontmatter' } })
    const typed = await index.note('tipos.md')
    expect(typed).not.toHaveProperty('issue')
    expect(typed).not.toHaveProperty('id')
    expect((await index.search('heaps')).map((hit) => hit.path).sort()).toEqual([
      'lista.md',
      'quebrada.md',
      'tipos.md',
    ])
  })

  it('lists a note above the size cap without reading it', async () => {
    const fs = await vault({
      'pequena.md': 'Texto curto.',
      'enorme.md': `${'palavra '.repeat(40)}[[pequena]]`,
    })
    const counted = countReads(fs)
    const index = await start(counted.fs, createMemoryIndexCache(), { maxIndexedBytes: 100 })

    expect(counted.reads).toEqual(['pequena.md'])
    expect(await index.note('enorme.md')).toMatchObject({
      title: 'enorme',
      links: [],
      issue: { code: 'too-large' },
    })
    expect((await index.search('enorme')).map((hit) => hit.path)).toEqual(['enorme.md'])
    expect(await index.backlinks('pequena.md')).toEqual([])
  })
})

describe('index G4: cache', () => {
  it('reads no note on a warm start of an unchanged vault, and answers the same', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    const cold = await start(fs, cache)
    const coldSnapshot = await fullSnapshot(cold)
    cold.dispose()
    expect(cache.stored.get(VAULT_ID)?.version).toBe(INDEX_VERSION)

    const counted = countReads(fs)
    const warm = await start(counted.fs, cache)

    expect(counted.reads).toEqual([])
    expect(await fullSnapshot(warm)).toEqual(coldSnapshot)
  })

  it('reads only the one note that changed while the index was off', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    await fs.write('notes/Árvores.md', '# Árvores\n\nAgora sobre heaps e [[Grafos]].\n')

    const counted = countReads(fs)
    const index = await start(counted.fs, cache)

    expect(counted.reads).toEqual(['notes/Árvores.md'])
    expect((await index.search('heaps')).map((hit) => hit.path)).toEqual(['notes/Árvores.md'])
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('reads a note rewritten with the same size while the index was off', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    const before = await fs.readText('daily/2026-12-01.md')
    const same = before.text.replace('Estudei', 'Revisei')
    expect(same.length).toBe(before.text.length)
    await fs.write('daily/2026-12-01.md', same)
    expect((await fs.stat('daily/2026-12-01.md'))?.size).toBe(before.stat.size)

    const counted = countReads(fs)
    const index = await start(counted.fs, cache)

    expect(counted.reads).toEqual(['daily/2026-12-01.md'])
    expect((await index.search('revisei')).map((hit) => hit.path)).toEqual(['daily/2026-12-01.md'])
  })

  it('picks up files added, removed and renamed while the index was off', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    await fs.write('notes/Filas.md', 'Filas de prioridade.\n')
    await fs.remove('daily/2026-12-01.md')
    await fs.rename('notes/Árvores.md', 'notes/estruturas/Árvores B.md')

    const counted = countReads(fs)
    const index = await start(counted.fs, cache)

    expect(counted.reads.sort()).toEqual(['notes/Filas.md', 'notes/estruturas/Árvores B.md'])
    expect(await index.note('daily/2026-12-01.md')).toBeNull()
    expect(await index.note('notes/Árvores.md')).toBeNull()
    expect((await index.note('notes/Grafos.md'))?.links[1]?.resolved).toBe('notes/Filas.md')
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('reads the notes of a folder renamed while the index was off, and nothing else', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    await fs.rename('notes', 'estudos')

    const counted = countReads(fs)
    const index = await start(counted.fs, cache)

    expect(counted.reads.sort()).toEqual(['estudos/Grafos.md', 'estudos/Árvores.md'])
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('discards a cache of another version and saves one of this version', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    const saved = cache.stored.get(VAULT_ID)
    if (saved === undefined) throw new Error('nothing was cached')
    for (const version of [INDEX_VERSION - 1, INDEX_VERSION + 1]) {
      cache.stored.set(VAULT_ID, { ...structuredClone(saved), version })

      const counted = countReads(fs)
      const index = await start(counted.fs, cache)

      expect(counted.reads.sort()).toEqual(SAMPLE_NOTES)
      expect(cache.stored.get(VAULT_ID)?.version).toBe(INDEX_VERSION)
      expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
      index.dispose()
    }
  })

  it('never uses the cache of another vault', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache, { vaultId: OTHER_VAULT_ID })).dispose()
    expect(cache.stored.has(OTHER_VAULT_ID)).toBe(true)

    const counted = countReads(fs)
    await start(counted.fs, cache)

    expect(counted.reads.sort()).toEqual(SAMPLE_NOTES)
    expect([...cache.stored.keys()].sort()).toEqual([VAULT_ID, OTHER_VAULT_ID])
  })

  it('discards a corrupt cache instead of trusting any of it', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    const good = cache.stored.get(VAULT_ID)
    if (good === undefined) throw new Error('nothing was cached')
    const entries = good.entries
    const [firstPath = '', firstRecord] = Object.entries(entries)[0] ?? []
    const corrupt: unknown[] = [
      'texto',
      [],
      { version: INDEX_VERSION },
      { version: String(INDEX_VERSION), entries },
      { version: INDEX_VERSION, entries: [] },
      { version: INDEX_VERSION, entries: null },
      { version: INDEX_VERSION, entries: { ...entries, [firstPath]: null } },
      { version: INDEX_VERSION, entries: { ...entries, [firstPath]: { size: 1 } } },
      {
        version: INDEX_VERSION,
        entries: { ...entries, [firstPath]: { ...(firstRecord as object), text: 7 } },
      },
      {
        version: INDEX_VERSION,
        entries: {
          ...entries,
          [firstPath]: { ...(firstRecord as object), links: [{ target: 'x', embed: 'sim' }] },
        },
      },
      {
        version: INDEX_VERSION,
        entries: {
          ...entries,
          [firstPath]: {
            ...(firstRecord as object),
            links: [{ target: 'x', embed: false, context: 'ab', mention: { start: 0, end: 9 } }],
          },
        },
      },
      ...[
        undefined,
        [{ line: 0, raw: '- [ ] a', checked: false, text: 'a', depth: 0, due: '2026-02-30' }],
        [{ line: -1, raw: '- [ ] a', checked: false, text: 'a', depth: 0 }],
        [{ line: 0, raw: '- [ ] a', checked: 'não', text: 'a', depth: 0 }],
        [{ line: 0, raw: '- [ ] a', checked: false, text: 'a', depth: 0, priority: 'urgent' }],
      ].map((tasks) => ({
        version: INDEX_VERSION,
        entries: { ...entries, [firstPath]: { ...(firstRecord as object), tasks } },
      })),
    ]
    const expected = await freshSnapshot(fs)
    for (const value of corrupt) {
      cache.stored.set(VAULT_ID, value as StoredIndex)

      const counted = countReads(fs)
      const index = await start(counted.fs, cache)

      expect(counted.reads.sort(), JSON.stringify(value).slice(0, 80)).toEqual(SAMPLE_NOTES)
      expect(await fullSnapshot(index)).toEqual(expected)
      expect(cache.stored.get(VAULT_ID)?.version).toBe(INDEX_VERSION)
      index.dispose()
    }
  })

  it('ignores a cached search index that was not built from the cached records', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    const before = structuredClone(cache.stored.get(VAULT_ID))
    if (before === undefined) throw new Error('nothing was cached')
    await fs.write('notes/Árvores.md', 'Agora sobre zebras e [[Grafos]].\n')
    const updated = await start(fs, cache)
    await whenIdle(updated)
    updated.dispose()
    const after = cache.stored.get(VAULT_ID)
    if (after === undefined) throw new Error('nothing was cached')
    const blob = after.search as Record<string, unknown>
    const expected = await freshSnapshot(fs)
    const variants: unknown[] = [
      before.search,
      'texto',
      { ...blob, index: '{"quebrado":' },
      { ...blob, index: 7 },
      { ...blob, titleOnly: 'x' },
      { ...blob, titleOnly: [7] },
      { ...blob, titleOnly: ['notes/Grafos.md'] },
      { ...blob, built: 'outro' },
    ]
    for (const search of variants) {
      cache.stored.set(VAULT_ID, { ...structuredClone(after), search })

      const counted = countReads(fs)
      const index = await start(counted.fs, cache)

      expect(counted.reads, JSON.stringify(search).slice(0, 60)).toEqual([])
      expect(await fullSnapshot(index)).toEqual(expected)
      index.dispose()
    }
  })

  it('reopens a vault with notes known only by title as a fresh index would', async () => {
    const fs = await sample()
    await fs.write('notes/enorme.md', `${'palavra '.repeat(40)}[[Grafos]]`)
    await fs.write('notes/binário.md', Uint8Array.of(0xff, 0xfe))
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache, { maxIndexedBytes: 200 })).dispose()

    const counted = countReads(fs)
    const index = await start(counted.fs, cache, { maxIndexedBytes: 200 })

    expect(counted.reads).toEqual(['notes/binário.md'])
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs, { maxIndexedBytes: 200 }))
    expect((await index.search('enorme')).map((hit) => hit.path)).toEqual(['notes/enorme.md'])
  })

  it('works without a cache when the cache fails', async () => {
    const fs = await sample()
    const broken: IndexCache = {
      load: () => Promise.reject(new Error('banco indisponível')),
      save: () => Promise.reject(new Error('banco indisponível')),
      clear: () => Promise.reject(new Error('banco indisponível')),
    }
    const index = await start(fs, broken)

    expect(await index.status()).toMatchObject({ phase: 'ready' })
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
    await index.rebuild()
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
  })

  it('rebuild() gives exactly what a fresh index gives, reading every note again', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    // A record that looks valid and matches the file's stat but holds other text: only a rebuild
    // can find that out.
    const stat = await fs.stat('notes/Grafos.md')
    if (stat === null) throw new Error('missing note')
    const lie = analyzeNote('Texto que não está no arquivo sobre zebras.', stat)
    const stored = cache.stored.get(VAULT_ID)
    if (stored === undefined) throw new Error('nothing was cached')
    stored.entries['notes/Grafos.md'] = lie
    delete stored.search

    const counted = countReads(fs)
    const index = await start(counted.fs, cache)
    expect(counted.reads).toEqual([])
    expect((await index.note('notes/Grafos.md'))?.tags).toEqual([])
    expect((await index.search('zebras')).map((hit) => hit.path)).toEqual(['notes/Grafos.md'])

    await index.rebuild()

    expect(counted.reads.sort()).toEqual(SAMPLE_NOTES)
    expect((await index.note('notes/Grafos.md'))?.tags).toEqual(['estudo', 'algoritmos'])
    expect(await index.search('zebras')).toEqual([])
    expect(await fullSnapshot(index)).toEqual(await freshSnapshot(fs))
    await whenIdle(index)
    expect(cache.stored.get(VAULT_ID)?.entries['notes/Grafos.md']).not.toEqual(lie)
  })
})

describe('index G4: never writes to the vault', () => {
  it('only reads, through scans, change events, rebuilds and queries', async () => {
    const fs = await sample()
    const guarded = readOnly(fs)
    const cache = createMemoryIndexCache()
    const index = await start(guarded.fs, cache)

    await fs.write('notes/Nova.md', 'Nova nota com [[Grafos]].')
    await fs.rename('notes/Árvores.md', 'notes/Árvore.md')
    await fs.remove('daily')
    await whenIdle(index)
    await index.rebuild()
    await index.search('grafos')
    await index.notes()
    index.dispose()
    ;(await start(guarded.fs, cache)).dispose()

    expect(guarded.attempts).toEqual([])
  })
})

// ---- property test --------------------------------------------------------------------------

const NAMES = ['Grafos', 'Árvores', 'Filas', 'Heaps', 'grafos', 'Revisão', 'Busca', 'A']
const FOLDERS = ['', 'notes', 'notes/algoritmos', 'daily', 'Notes', 'arquivo', 'tracks']
const FRAGMENTS = [
  '# Título\n',
  '## Busca em largura\n',
  'Texto sobre grafos e revisão espaçada. ',
  '[[Grafos]] ',
  '[[Árvores|árvore]] ',
  '[[notes/Filas]] ',
  '[[A#Seção]] ',
  '![[img.png]] ',
  '[[Heaps]] ',
  '#estudo ',
  '#Estudo ',
  '`[[Filas]]` ',
  '```\n[[Heaps]] em código\n```\n',
  '\n',
  '- [ ] tarefa sobre [[Revisão]]\n',
  '<!-- [[Busca]] -->',
  '- [x] feita @done(2026-12-01)\n',
  '  - [ ] filha @due(2026-12-05) @priority(low)\n',
  '> - [ ] citada\n',
  '%%\n- [ ] comentada\n%%\n',
  '1. [ ] numerada @due(amanhã)\n',
  '```card\nid: c-1\nfront: Frente\nback: Verso\n```\n',
  '```card\nid: c-2\nfront: Outra\nback: Verso\n```\n',
  '```card\nid: c-3\nfront: Sem verso\n```\n',
  '- ```card\n  id: c-2\n  front: a\n  back: b\n  ```\n',
  '- [[Grafos]] primeiro\n',
  '  - [[Dois|o problema]]\n',
  '- [[Heaps]]\n',
]
const FRONTMATTER = [
  '',
  '---\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K6\ntags: [revisao]\n---\n',
  '---\nid: [quebrado\n---\n',
  '---\ncreated: 2026-12-01\n---\n',
  '---\ntype: track\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4T1\ntitle: Trilha\n---\n',
]

const PROBLEM_IDS = ['01JE5Z1AXRQ2N4V6B8D0F2H4KA', '01JE5Z1AXRQ2N4V6B8D0F2H4KB']
const PROBLEM_FRONTMATTER = [
  `---\ntype: problem\nid: ${PROBLEM_IDS[0] ?? ''}\ntitle: Dois\ndifficulty: easy\n---\n`,
  `---\ntype: problem\nid: ${PROBLEM_IDS[1] ?? ''}\ntopics: [grafos, 1]\n---\n`,
  '---\ntype: problem\ndifficulty: [x]\nsource: ftp://x\n---\n',
  '---\ntitle: [quebrado\n---\n',
  '',
]
const LOG_FILES = [
  '.studydom/log/mac/2026-12.jsonl',
  '.studydom/log/mac/2026-12 (1).jsonl',
  '.studydom/log/win/2026-11.jsonl',
]

/** Problems, their solutions and the event log: a line appended, a line broken, a file gone. */
async function randomProblemOperation(fs: VaultFS, random: () => number): Promise<void> {
  const roll = random()
  const folder = `problems/${pick(random, ['Dois', 'Heap', 'dois'])}`
  if (roll < 0.25) {
    await fs.write(
      `${folder}/problem.md`,
      pick(random, PROBLEM_FRONTMATTER) + compose(random, FRAGMENTS, 3),
    )
  } else if (roll < 0.4) {
    await fs.write(
      `${folder}/solutions/${pick(random, ['a', 'b'])}.${pick(random, ['js', 'ts', 'py', 'md'])}`,
      'x',
    )
  } else if (roll < 0.9) {
    const path = pick(random, LOG_FILES)
    const before = await fs.readText(path).then(
      (read) => read.text,
      () => '',
    )
    const total = Math.floor(random() * 3)
    const review = {
      type: 'review',
      item: pick(random, ['c-1', 'c-2', 'c-3', ...PROBLEM_IDS]),
      kind: pick(random, ['card', 'card', 'problem']),
      rating: pick(random, [1, 2, 3, 4, 4, 9]),
    }
    const attempt = {
      type: 'attempt',
      problem: pick(random, PROBLEM_IDS),
      solution: 'a.py',
      lang: 'py',
      passed: Math.floor(random() * (total + 1)),
      total,
      durationMs: 1,
    }
    const event = {
      v: random() < 0.9 ? 1 : 2,
      id: pick(random, [
        '01JE5Z1AXRQ2N4V6B8D0F2H4M1',
        '01JE5Z1AXRQ2N4V6B8D0F2H4M2',
        '01JE5Z1AXRQ2N4V6B8D0F2H4M3',
        '01JE5Z1AXRQ2N4V6B8D0F2H4M4',
      ]),
      at: `2026-12-0${String(1 + Math.floor(random() * 3))}T1${String(Math.floor(random() * 3))}:00:00.000Z`,
      device: 'mac',
      ...pick(random, [
        review,
        review,
        attempt,
        attempt,
        { type: 'studied', note: '01JE5Z1AXRQ2N4V6B8D0F2H4K6' },
        {
          type: 'focus',
          startedAt: '2026-12-01T09:00:00.000Z',
          durationMs: pick(random, [25 * 60_000, 0, 5 * 3_600_000]),
        },
      ]),
    }
    const line = random() < 0.85 ? JSON.stringify(event) : '{"v":1,'
    await fs.write(path, `${before}${line}\n`)
  } else {
    await fs.remove(pick(random, LOG_FILES))
  }
}

async function randomOperation(fs: VaultFS, random: () => number): Promise<void> {
  if (random() < 0.2) {
    await randomProblemOperation(fs, random)
    return
  }
  const entries = await fs.list('', { recursive: true })
  const files = entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path)
  const dirs = entries.filter((entry) => entry.kind === 'dir').map((entry) => entry.path)
  const notePath = () => {
    const folder = pick(random, FOLDERS)
    const name = `${pick(random, NAMES)}.md`
    return folder === '' ? name : `${folder}/${name}`
  }
  const noteText = () => pick(random, FRONTMATTER) + compose(random, FRAGMENTS, 8)
  const roll = random()
  if (roll < 0.25) {
    await fs.write(notePath(), noteText())
  } else if (roll < 0.4 && files.length > 0) {
    await fs.write(pick(random, files), noteText())
  } else if (roll < 0.5 && entries.length > 0) {
    await fs.remove(pick(random, entries).path)
  } else if (roll < 0.62 && files.length > 0) {
    const from = pick(random, files)
    const caseOnly = random() < 0.3
    const to = caseOnly ? from.replace(/[^/]+$/u, (name) => name.toUpperCase()) : notePath()
    await fs.rename(from, to)
  } else if (roll < 0.7 && dirs.length > 0) {
    await fs.rename(
      pick(random, dirs),
      pick(random, ['pasta', 'Notas', 'notes/sub', 'outra/funda']),
    )
  } else if (roll < 0.76) {
    await fs.write('attachments/img.png', Uint8Array.of(137, 80, 78, 71))
  } else if (roll < 0.82) {
    await fs.write(`${pick(random, ['vazia', 'notes/nova', 'arquivo'])}/.keep`, '')
  } else if (roll < 0.86) {
    await fs.write(`.studydom/trash/${String(Math.floor(random() * 5))}.md`, noteText())
  } else if (roll < 0.9 && files.length > 0) {
    await fs.rename(
      pick(random, files),
      `.studydom/trash/x${String(Math.floor(random() * 1e6))}.md`,
    )
  } else if (roll < 0.94) {
    await fs.write(notePath(), Uint8Array.of(0xc3, 0x28))
  } else if (files.length > 0) {
    const path = pick(random, files)
    await fs.write(path, await fs.readBytes(path).then((read) => read.bytes))
  }
}

describe('index G4: incremental updates equal a fresh index (property)', () => {
  it('stays equal to a fresh index through random sequences of vault operations', async () => {
    // The sequences must reach the review schedule, not only empty queues.
    const reached = { scheduled: 0, fresh: 0, skipped: 0, broken: 0, tracks: 0, studied: 0 }
    for (let seed = 1; seed <= 40; seed++) {
      const random = seededRandom(seed)
      const fs = createMemoryVaultFS()
      const cache = createMemoryIndexCache()
      const index = await start(fs, cache)
      for (let step = 0; step < 30; step++) {
        try {
          await randomOperation(fs, random)
        } catch (error) {
          // Refused by the vault (a name taken, a file in the way): part of the sequence too.
          if (!(error instanceof VaultFsError)) throw error
        }
        if (random() < 0.4) await whenIdle(index)
      }
      await whenIdle(index)

      const expected = await freshSnapshot(fs)
      expect(await fullSnapshot(index), `seed ${String(seed)}`).toEqual(expected)
      reached.scheduled += expected.reviews.forecast.reduce((sum, day) => sum + day.due, 0)
      reached.fresh += expected.reviews.fresh.length
      reached.skipped += expected.reviews.skipped.length
      reached.broken += expected.reviews.broken.length
      reached.tracks += expected.tracks.reduce((sum, track) => sum + track.items.length, 0)
      reached.studied += expected.activity.days.filter((day) => day.studied).length
      index.dispose()

      // And what it left in the cache gives the same answers after a reopen.
      const reopened = await start(fs, cache)
      expect(await fullSnapshot(reopened), `seed ${String(seed)}, reopened`).toEqual(expected)
      reopened.dispose()
    }
    expect(
      Object.values(reached).every((count) => count > 0),
      JSON.stringify(reached),
    ).toBe(true)
  }, 60_000)
})
