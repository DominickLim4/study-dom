import { describe, expect, it } from 'vitest'
import type { HealthGroup, HealthKind } from '@/vault'
import { canCreateNote, healthSummary, kindWords, lineText } from './strings'

function group(kind: HealthKind, count: number): HealthGroup {
  return { kind, count, findings: [] }
}

describe('healthSummary', () => {
  it('is calm when there is nothing to tidy', () => {
    expect(healthSummary([])).toBe('Tudo em ordem.')
  })

  it('says how many things and of what kind, in words', () => {
    expect(healthSummary([group('broken-link', 1)])).toBe(
      'Uma coisa para arrumar: 1 link quebrado.',
    )
    expect(healthSummary([group('broken-link', 2), group('orphan', 1)])).toBe(
      '3 coisas para arrumar: 2 links quebrados e 1 nota solta.',
    )
    expect(
      healthSummary([group('broken-link', 2), group('orphan', 1), group('empty-file', 4)]),
    ).toBe('7 coisas para arrumar: 4 arquivos vazios, 2 links quebrados e 1 nota solta.')
  })

  it('names the two largest kinds and counts the rest', () => {
    expect(
      healthSummary([
        group('broken-link', 2),
        group('orphan', 1),
        group('empty-file', 4),
        group('reading', 1),
      ]),
    ).toBe('8 coisas para arrumar: 4 arquivos vazios, 2 links quebrados e mais 2.')
  })
})

describe('the words of a kind', () => {
  it('names every kind of note the loose notes leave out, the topics of questions too', () => {
    expect(kindWords.orphan.about).toMatch(/temas de questões/u)
  })
})

describe('the words of a finding', () => {
  it('counts lines from 1, as a person reads them', () => {
    expect(lineText(0)).toBe('Linha 1')
    expect(lineText(11)).toBe('Linha 12')
  })

  it('offers to create a note only for a link to a note', () => {
    expect(canCreateNote({ target: 'Grafos', embed: false })).toBe(true)
    expect(canCreateNote({ target: 'pasta/Grafos.md', embed: false })).toBe(true)
    expect(canCreateNote({ target: 'mapa.png', embed: true })).toBe(false)
    expect(canCreateNote({ target: 'Grafos', embed: true })).toBe(false)
    expect(canCreateNote({ target: 'diagrama.excalidraw', embed: false })).toBe(false)
    expect(canCreateNote({ target: '   ', embed: false })).toBe(false)
  })
})
