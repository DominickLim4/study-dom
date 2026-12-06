import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { createExplainDrafts, explainDraftKey } from './drafts'

// The draft of "Explicar de memória" stays on the device, never in the vault: one per vault and
// note, there again after a reload, gone once kept or discarded.

describe('explain drafts', () => {
  it('keeps the text and whether the explanation was open, for the next page', async () => {
    const { local } = createMemoryPlatform()
    await createExplainDrafts(local, 'v1').save('notes/Árvores.md', {
      text: 'Sem ciclos',
      open: true,
    })
    const reloaded = createExplainDrafts(local, 'v1')
    expect(await reloaded.load('notes/Árvores.md')).toEqual({ text: 'Sem ciclos', open: true })
  })

  it('keeps one draft per vault and per note', async () => {
    const { local } = createMemoryPlatform()
    await createExplainDrafts(local, 'v1').save('notes/A.md', { text: 'a', open: false })
    expect(await createExplainDrafts(local, 'v2').load('notes/A.md')).toBeNull()
    expect(await createExplainDrafts(local, 'v1').load('notes/B.md')).toBeNull()
  })

  it('finds the draft whatever the case or Unicode form of the path', async () => {
    const { local } = createMemoryPlatform()
    const drafts = createExplainDrafts(local, 'v1')
    await drafts.save('notes/Árvores.md', { text: 'x', open: false })
    expect(await drafts.load('notes/árvores.md')).toEqual({ text: 'x', open: false })
  })

  it('forgets a discarded draft, and one left empty and closed', async () => {
    const { local } = createMemoryPlatform()
    const drafts = createExplainDrafts(local, 'v1')
    await drafts.save('notes/A.md', { text: 'a', open: true })
    await drafts.discard('notes/A.md')
    expect(await local.get(explainDraftKey('v1', 'notes/A.md'))).toBeUndefined()
    await drafts.save('notes/A.md', { text: 'b', open: true })
    await drafts.save('notes/A.md', { text: '  ', open: false })
    expect(await local.get(explainDraftKey('v1', 'notes/A.md'))).toBeUndefined()
  })

  it('reads anything else stored under the key as no draft', async () => {
    const { local } = createMemoryPlatform()
    const key = explainDraftKey('v1', 'notes/A.md')
    const drafts = createExplainDrafts(local, 'v1')
    for (const value of ['texto', { text: 3 }, { v: 2, text: 'a', open: true }, null]) {
      await local.set(key, value)
      expect(await drafts.load('notes/A.md')).toBeNull()
    }
  })
})
