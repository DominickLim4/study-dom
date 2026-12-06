import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { keepExplanation, type KeepDeps } from './keep'

// "Guardar" of "Explicar de memória": the text goes to today's daily note first; only then is the
// note recorded as studied, and only when it has an id (as "Marcar nota como estudada" does).

const NOW = new Date(2026, 11, 6, 9, 0)
const DAILY = 'daily/2026-12-06.md'
const NOTE = 'estudos/Árvores.md'

function deps(fs: VaultFS, overrides: Partial<KeepDeps> = {}) {
  const studied: string[] = []
  const flushed: VaultPath[] = []
  const all: KeepDeps = {
    fs,
    flushPending: (path) => {
      flushed.push(path)
      return Promise.resolve(true)
    },
    linkTextFor: (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, ''),
    noteId: () => Promise.resolve('01JE0000000000000000000000'),
    recordStudied: (id) => {
      studied.push(id)
      return Promise.resolve('saved')
    },
    now: () => NOW,
    ...overrides,
  }
  return { all, studied, flushed }
}

describe('keepExplanation', () => {
  it('appends to the daily note, then records the note as studied', async () => {
    const fs = createMemoryVaultFS()
    const { all, studied, flushed } = deps(fs)
    const outcome = await keepExplanation(all, NOTE, 'Não tem ciclos.')
    expect(outcome).toEqual({ kept: true, daily: DAILY, studied: 'saved' })
    expect((await fs.readText(DAILY)).text).toContain(
      '## Explicado de memória: [[Árvores]]\n\nNão tem ciclos.\n',
    )
    expect(studied).toEqual(['01JE0000000000000000000000'])
    // What the editor holds of the daily note is saved first, so the section goes on top of it.
    expect(flushed).toEqual([DAILY])
  })

  it('keeps the text but records nothing for a note without an id', async () => {
    const fs = createMemoryVaultFS()
    const { all, studied } = deps(fs, { noteId: () => Promise.resolve(null) })
    expect(await keepExplanation(all, NOTE, 'Texto.')).toEqual({
      kept: true,
      daily: DAILY,
      studied: 'no-id',
    })
    expect(studied).toEqual([])
  })

  it('says how the record went when the log only queued or refused it', async () => {
    const fs = createMemoryVaultFS()
    const queued = deps(fs, { recordStudied: () => Promise.resolve('queued') })
    expect(await keepExplanation(queued.all, NOTE, 'Um.')).toMatchObject({ studied: 'queued' })
    const failed = deps(fs, { recordStudied: () => Promise.reject(new Error('log')) })
    expect(await keepExplanation(failed.all, NOTE, 'Dois.')).toMatchObject({
      kept: true,
      studied: 'failed',
    })
  })

  it('writes nothing and records nothing when the daily note has unsaved text it cannot save', async () => {
    const fs = createMemoryVaultFS()
    const { all, studied } = deps(fs, { flushPending: () => Promise.resolve(false) })
    expect(await keepExplanation(all, NOTE, 'Texto.')).toEqual({ kept: false, reason: 'unsaved' })
    expect(await fs.stat(DAILY)).toBeNull()
    expect(studied).toEqual([])
  })

  it('records nothing when the section cannot be added to the daily note', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, '```js\naberto\n')
    const { all, studied } = deps(fs)
    expect(await keepExplanation(all, NOTE, 'Texto.')).toEqual({ kept: false, reason: 'blocked' })
    expect(studied).toEqual([])
  })

  it('reports a storage failure as an error, recording nothing', async () => {
    const base = createMemoryVaultFS()
    const fs: VaultFS = { ...base, write: () => Promise.reject(new Error('disco')) }
    const { all, studied } = deps(fs)
    expect(await keepExplanation(all, NOTE, 'Texto.')).toEqual({ kept: false, reason: 'error' })
    expect(studied).toEqual([])
  })
})
