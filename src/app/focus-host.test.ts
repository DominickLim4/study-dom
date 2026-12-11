import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { VaultPath } from '@/platform/types'
import { pathKey, type IndexedProblem, type VaultIndex } from '@/vault'
import { topicOfRoute, type FocusCatalog } from './focus-host'
import { APP_MODULES, startModules } from './modules'
import { parseHash } from './router'
import { probeModule } from './testing/probe-module'

// The subject of a focus session started on what the focused pane shows: here, a problem, by its
// address, as the timer records it.

let stop: () => void = () => undefined
beforeEach(() => {
  stop = startModules()
})
afterEach(() => {
  stop()
})

const STATEMENT = 'problems/Two Sum/problem.md'

function catalogOf(typed: Readonly<Record<string, { type: string; title: string }>>): FocusCatalog {
  return {
    get: (path: VaultPath) => typed[pathKey(path)] ?? null,
    lessonAt: () => null,
    lessonIn: () => null,
  }
}

/** An index that knows the problems given, and no note's id. */
function indexOf(problems: Partial<IndexedProblem>[]): VaultIndex {
  return {
    problems: () => Promise.resolve(problems as IndexedProblem[]),
    note: () => Promise.resolve(null),
  } as unknown as VaultIndex
}

const known = { path: STATEMENT, dir: 'problems/Two Sum', id: 'p-1', title: 'Soma de dois' }

describe('the focus subject of a problem', () => {
  it('is the problem, its statement and its id, from its workspace', async () => {
    const typed = catalogOf({ [pathKey(STATEMENT)]: { type: 'problem', title: 'Soma de dois' } })
    expect(await topicOfRoute(parseHash('#/problems/Two%20Sum'), typed, indexOf([known]))).toEqual({
      subject: { kind: 'problem', id: 'p-1', path: STATEMENT },
      label: 'Soma de dois',
    })
  })

  it('is the same before the typed notes are known', async () => {
    expect(
      await topicOfRoute(parseHash('#/problems/Two%20Sum'), catalogOf({}), indexOf([known])),
    ).toEqual({
      subject: { kind: 'problem', id: 'p-1', path: STATEMENT },
      label: 'problem',
    })
  })

  it('is the problem from its statement, opened as a note', async () => {
    const typed = catalogOf({ [pathKey(STATEMENT)]: { type: 'problem', title: 'Soma de dois' } })
    expect(
      await topicOfRoute(
        parseHash('#/notes/problems/Two%20Sum/problem.md'),
        typed,
        indexOf([known]),
      ),
    ).toEqual({
      subject: { kind: 'problem', id: 'p-1', path: STATEMENT },
      label: 'Soma de dois',
    })
  })

  it('is nothing on the list', async () => {
    expect(await topicOfRoute(parseHash('#/problems'), catalogOf({}), indexOf([known]))).toBeNull()
  })
})

describe('the focus subject of a module’s place', () => {
  it('is the note the place is about (its pathOf), as that note is a subject', async () => {
    const undo = startModules([...APP_MODULES, probeModule])
    try {
      expect(await topicOfRoute(parseHash('#/sonda/item/A'), catalogOf({}), indexOf([]))).toEqual({
        subject: { kind: 'note', path: 'sonda/A.md' },
        label: 'A',
      })
      const typed = catalogOf({ 'sonda/a.md': { type: 'sonda', title: 'Item A' } })
      expect(await topicOfRoute(parseHash('#/sonda/item/A'), typed, indexOf([]))).toEqual({
        subject: { kind: 'note', path: 'sonda/A.md' },
        label: 'Item A',
      })
      // A place about no note has no subject.
      expect(await topicOfRoute(parseHash('#/sonda'), catalogOf({}), indexOf([]))).toBeNull()
    } finally {
      undo()
    }
  })
})

describe('the focus subject of a roadmap', () => {
  const ROADMAP = 'tracks/Sub/Caminhos.md'
  /** An index that knows the id of the roadmap's note, and no problem. */
  const index = {
    problems: () => Promise.resolve([]),
    note: (path: VaultPath) =>
      Promise.resolve(pathKey(path) === pathKey(ROADMAP) ? { id: 't-caminhos' } : null),
  } as unknown as VaultIndex

  it('is its note, named by the title the typed notes give it', async () => {
    const typed = catalogOf({ [pathKey(ROADMAP)]: { type: 'track', title: 'Caminhos do grafo' } })
    expect(await topicOfRoute(parseHash('#/notes/tracks/Sub/Caminhos.md'), typed, index)).toEqual({
      subject: { kind: 'note', id: 't-caminhos', path: ROADMAP },
      label: 'Caminhos do grafo',
    })
  })

  it('is nothing on its map or on the list', async () => {
    const typed = catalogOf({ [pathKey(ROADMAP)]: { type: 'track', title: 'Caminhos do grafo' } })
    expect(await topicOfRoute(parseHash('#/tracks/Sub/Caminhos.md'), typed, index)).toBeNull()
    expect(await topicOfRoute(parseHash('#/tracks'), typed, index)).toBeNull()
  })
})
