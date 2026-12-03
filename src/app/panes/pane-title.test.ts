import { describe, expect, it } from 'vitest'
import type { TypedNotes } from '@/features/notes'
import { paneTitle } from './Workspace'

const types: TypedNotes = {
  get: (path) =>
    path === 'problems/Ilhas/problem.md' ? { type: 'problem', title: 'Ilhas' } : null,
  version: () => 1,
  subscribe: () => () => undefined,
}

describe('the title of a pane', () => {
  it('names a typed note by its title, as its tab and heading do', () => {
    expect(paneTitle({ name: 'note', path: 'problems/Ilhas/problem.md' }, types)).toBe('Ilhas')
  })

  it('names a plain note, or a typed note not known yet, by its file name', () => {
    expect(paneTitle({ name: 'note', path: 'notes/Grafos.md' }, types)).toBe('Grafos')
    expect(paneTitle({ name: 'note', path: 'problems/Ilhas/problem.md' })).toBe('problem')
  })
})
