import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TypedNotes } from '@/features/notes'
import { startModules } from '@/app/modules'
import { parseHash } from '@/app/router'
import { paneTitle } from './Workspace'

// The app as it starts: its modules installed.
let stop: () => void = () => undefined
beforeEach(() => {
  stop = startModules()
})
afterEach(() => {
  stop()
})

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

  it('names a problem’s workspace by its folder, and the list by its area', () => {
    expect(paneTitle(parseHash('#/problems/Two%20Sum'), types)).toBe('Two Sum')
    expect(paneTitle(parseHash('#/problems?dificuldade=hard'), types)).toBe('Problemas')
  })

  it('names a plain note, or a typed note not known yet, by its file name', () => {
    expect(paneTitle({ name: 'note', path: 'notes/Grafos.md' }, types)).toBe('Grafos')
    expect(paneTitle({ name: 'note', path: 'problems/Ilhas/problem.md' })).toBe('problem')
  })
})
