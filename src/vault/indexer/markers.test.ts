import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { writeNoteMarker } from '@/vault/note-marker'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import { INDEX_VERSION, analyzeNote, parseRecord } from './record'
import type { IndexCache, VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const fast: IndexOptions = {
  settleMs: 0,
  maxSettleMs: 0,
  saveDelayMs: 0,
  retryDelayMs: 5,
  progressIntervalMs: 0,
}
const STAT = { size: 10, mtime: 1 }

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function vault(contents: Record<VaultPath, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

async function start(fs: VaultFS, cache: IndexCache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

describe('note markers in the index', () => {
  it('bumped the cache version for the new record field', () => {
    // 13 brought the marker; later versions keep it.
    expect(INDEX_VERSION).toBeGreaterThanOrEqual(13)
  })

  it('reads the marker line, or an Obsidian-style list, into the record', () => {
    expect(analyzeNote('---\nmarker: alta\n---\n', STAT).marker).toEqual({
      importance: 'alta',
      pinned: false,
    })
    expect(analyzeNote('---\nmarker:\n  - fixada\n  - Média\n---\n', STAT).marker).toEqual({
      importance: 'media',
      pinned: true,
    })
    expect(analyzeNote('---\nmarker: urgente\n---\n', STAT)).not.toHaveProperty('marker')
    expect(analyzeNote('Sem frontmatter\n', STAT)).not.toHaveProperty('marker')
  })

  it('keeps the marker through the cache, and refuses one of the wrong shape', () => {
    const record = analyzeNote('---\nmarker: ["fixada","baixa"]\n---\n', STAT)
    expect(parseRecord(JSON.parse(JSON.stringify(record)))?.marker).toEqual({
      importance: 'baixa',
      pinned: true,
    })
    expect(parseRecord({ ...record, marker: { importance: 'urgente', pinned: true } })).toBeNull()
  })

  it('gives the marker in notes(), note() and search hits, and nothing for unmarked notes', async () => {
    const fs = await vault({
      'notes/Grafos.md': '---\nmarker: [fixada, alta]\n---\nGrafos e árvores.\n',
      'notes/Filas.md': 'Filas e árvores.\n',
    })
    const index = await start(fs)
    const notes = await index.notes()
    expect(notes.find((note) => note.path === 'notes/Grafos.md')?.marker).toEqual({
      importance: 'alta',
      pinned: true,
    })
    expect(notes.find((note) => note.path === 'notes/Filas.md')).not.toHaveProperty('marker')
    expect((await index.note('notes/Grafos.md'))?.marker?.pinned).toBe(true)
    const hits = await index.search('arvores')
    expect(hits.find((hit) => hit.path === 'notes/Grafos.md')?.marker).toEqual({
      importance: 'alta',
      pinned: true,
    })
    expect(hits.find((hit) => hit.path === 'notes/Filas.md')).not.toHaveProperty('marker')
  })

  it('follows a marker written by the app', async () => {
    const fs = await vault({ 'notes/Grafos.md': 'Corpo.\n' })
    const index = await start(fs)
    await writeNoteMarker(fs, 'notes/Grafos.md', { importance: 'baixa', pinned: false })
    await new Promise((resolve) => setTimeout(resolve, 20))
    await whenIdle(index)
    expect((await index.note('notes/Grafos.md'))?.marker).toEqual({
      importance: 'baixa',
      pinned: false,
    })
  })
})
