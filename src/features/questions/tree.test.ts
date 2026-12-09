import { describe, expect, it } from 'vitest'
import type { IndexedQuestionTopic } from '@/vault'
import {
  buildTree,
  groupSelection,
  percentRight,
  rightShare,
  toggleTopics,
  worstRecentTopic,
  type TreeNode,
} from './tree'

function topic(
  path: string,
  title: string,
  groups: string[],
  extra: Partial<IndexedQuestionTopic> = {},
): IndexedQuestionTopic {
  return {
    path,
    source: 'own',
    title,
    groups,
    questions: [],
    broken: [],
    total: 0,
    answered: 0,
    right: 0,
    wrong: 0,
    ...extra,
  }
}

const redes = topic('questions/Informática/Redes.md', 'Redes', ['Informática'], {
  total: 10,
  answered: 8,
  right: 6,
  wrong: 2,
})
const so = topic('questions/Informática/SO.md', 'Sistemas operacionais', ['Informática'], {
  total: 4,
  answered: 0,
})
const crase = topic('questions/Crase.md', 'Crase', [], { total: 3, answered: 3, right: 3 })
const aula = topic('courses/Go/m1/aula.md', 'Variáveis', ['Go', 'Módulo 1'], {
  source: 'course',
  total: 2,
  answered: 1,
  right: 0,
  wrong: 1,
  course: { dir: 'courses/Go', title: 'Go', lesson: 'L1', target: 'aula' },
})
const BANK = [redes, so, crase, aula]

/** The tree as names, groups with their children. */
function shape(nodes: TreeNode[]): unknown[] {
  return nodes.map((node) =>
    node.kind === 'topic' ? node.topic.title : { [node.name]: shape(node.children) },
  )
}

describe('buildTree', () => {
  it('splits my topics from those of the courses, folders before topics', () => {
    const tree = buildTree(BANK, '')
    expect(shape(tree.own)).toEqual([{ Informática: ['Redes', 'Sistemas operacionais'] }, 'Crase'])
    expect(shape(tree.course)).toEqual([{ Go: [{ 'Módulo 1': ['Variáveis'] }] }])
  })

  it('adds up the topics below each group', () => {
    const [group] = buildTree(BANK, '').own
    expect(group).toMatchObject({
      kind: 'group',
      paths: [redes.path, so.path],
      total: 14,
      answered: 8,
      right: 6,
      wrong: 2,
    })
  })

  it('finds topics by name, without minding accents or case, keeping their groups', () => {
    const tree = buildTree(BANK, 'variaveis')
    expect(shape(tree.own)).toEqual([])
    expect(shape(tree.course)).toEqual([{ Go: [{ 'Módulo 1': ['Variáveis'] }] }])
    expect(shape(buildTree(BANK, '  SISTEMAS ').own)).toEqual([
      { Informática: ['Sistemas operacionais'] },
    ])
  })
})

describe('selection', () => {
  it('says whether a group is chosen whole, in part or not at all', () => {
    const paths = [redes.path, so.path]
    expect(groupSelection(paths, new Set())).toBe('none')
    expect(groupSelection(paths, new Set([redes.path]))).toBe('some')
    expect(groupSelection(paths, new Set(paths))).toBe('all')
    expect(groupSelection([], new Set())).toBe('none')
  })

  it('chooses every topic of a group, or clears them all when all were chosen', () => {
    const paths = [redes.path, so.path]
    expect([...toggleTopics(new Set([redes.path]), paths)]).toEqual(paths)
    expect([...toggleTopics(new Set([...paths, crase.path]), paths)]).toEqual([crase.path])
  })
})

describe('numbers', () => {
  it('gives the share of answered questions that were right, none before any answer', () => {
    expect(percentRight({ answered: 8, right: 6 })).toBe(75)
    expect(percentRight({ answered: 3, right: 1 })).toBe(33)
    expect(percentRight({ answered: 0, right: 0 })).toBeNull()
  })

  it('fills the bar with the same share the percentage gives', () => {
    // 3 of 4 answered right, out of 10: the bar is 75% full, as the number says.
    expect(rightShare({ answered: 4, right: 3 })).toBe(0.75)
    expect(rightShare({ answered: 0, right: 0 })).toBe(0)
  })

  it('points to the topic of the latest wrong answer', () => {
    const withDates = [
      {
        ...redes,
        questions: [{ id: 'r1', state: 'wrong' as const, lastAt: '2026-12-01T10:00:00Z' }],
      },
      {
        ...aula,
        questions: [{ id: 'a1', state: 'wrong' as const, lastAt: '2026-12-05T10:00:00Z' }],
      },
      {
        ...crase,
        questions: [{ id: 'c1', state: 'right' as const, lastAt: '2026-12-08T10:00:00Z' }],
      },
    ]
    expect(worstRecentTopic(withDates)?.path).toBe(aula.path)
    expect(worstRecentTopic([crase])).toBeNull()
  })
})
