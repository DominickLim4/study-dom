import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { createNotesRuntime, type NotesRuntime } from './runtime'

// "Explicar de memória" › "Guardar" in the notes runtime: the note's id comes from the index when
// it knows the note, and from the note's file when the index cannot tell (not open yet, not
// holding the note yet), never "no id" for an index that simply does not know.

const NOTE = 'notes/Árvores.md'
const ID = '01JE2222222222222222222222'
const NOW = new Date(2026, 11, 6, 9, 0)

let runtime: NotesRuntime | undefined

afterEach(() => {
  runtime?.dispose()
  runtime = undefined
})

describe('keepExplanation in the notes runtime', () => {
  it('records the id from the note file while the index is not open', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(NOTE, `---\nid: ${ID}\n---\n# Árvores\n`)
    const studied: string[] = []
    runtime = createNotesRuntime({
      vaultId: 'v1',
      fs,
      local: createMemoryPlatform().local,
      recovery: null,
      index: () => null,
      subscribeIndex: () => () => undefined,
      registerPendingWrite: () => () => undefined,
      now: () => NOW,
      flushPending: () => Promise.resolve(true),
      recordStudied: (id) => {
        studied.push(id)
        return Promise.resolve('saved')
      },
    })
    expect(await runtime.keepExplanation(NOTE, 'Não tem ciclos.')).toEqual({
      kept: true,
      daily: 'daily/2026-12-06.md',
      studied: 'saved',
    })
    expect(studied).toEqual([ID])
  })
})
