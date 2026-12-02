import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { TREE_VIEW_KEY, createTreeViewState } from './tree-view'

async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('the tree view kept on the device', () => {
  it('starts on the notes view, and shows a choice once it is saved', async () => {
    const { local } = createMemoryPlatform()
    const state = createTreeViewState(local)
    expect(state.getSnapshot()).toBeNull()
    state.load()
    await settled()
    expect(state.getSnapshot()).toBe('notes')

    let heard = 0
    state.subscribe(() => heard++)
    await state.set('all')
    expect(state.getSnapshot()).toBe('all')
    expect(await local.get(TREE_VIEW_KEY)).toBe('all')
    expect(heard).toBe(1)
  })

  it('reads what was remembered, ignores what it does not know, and survives a broken device', async () => {
    const { local } = createMemoryPlatform()
    await local.set(TREE_VIEW_KEY, 'all')
    const remembered = createTreeViewState(local)
    remembered.load()
    await settled()
    expect(remembered.getSnapshot()).toBe('all')

    await local.set(TREE_VIEW_KEY, 'tudo')
    const unknown = createTreeViewState(local)
    unknown.load()
    await settled()
    expect(unknown.getSnapshot()).toBe('notes')

    const broken = createTreeViewState({
      get: () => Promise.reject(new Error('no storage')),
      set: () => Promise.reject(new Error('no storage')),
      delete: () => Promise.resolve(),
    })
    broken.load()
    await settled()
    expect(broken.getSnapshot()).toBe('notes')
    await broken.set('all')
    expect(broken.getSnapshot()).toBe('all')
  })
})
