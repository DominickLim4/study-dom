import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError } from '@/platform/types'
import { readFrontmatter } from './indexer/frontmatter'
import { composedNoteText, readNote, saveNoteBody, splitFrontmatter } from './notes'
import {
  MAX_TRACK_ITEMS,
  TrackInputError,
  createTrack,
  isTrackPath,
  readTrackItems,
  rewriteTrackItems,
} from './tracks'

describe('readTrackItems', () => {
  it('reads one link per list item, nested lists flattened, the rest of the line as text', () => {
    const body = [
      'Uma trilha para [[não é item]].',
      '- [[Grafos]]',
      '  - [[Busca em largura|BFS]] — antes do Dijkstra',
      '    1. [[problems/Dois/problem]]: resolver duas vezes',
      '* ![[figura.png]]',
      '- [ ] [[Heap]] (caixa ignorada)',
      '- texto sem link',
      '```',
      '- [[Dentro do código]]',
      '```',
      '- `[[código]]` e [[Depois]]',
      '> - [[Citado]]',
      '- [[A]] e [[B]]',
      '- [[#Seção]]',
    ].join('\n')
    expect(readTrackItems(body)).toEqual([
      { target: 'Grafos', text: '', line: 1 },
      { target: 'Busca em largura', alias: 'BFS', text: 'antes do Dijkstra', line: 2 },
      { target: 'problems/Dois/problem', text: 'resolver duas vezes', line: 3 },
      { target: 'Heap', text: '(caixa ignorada)', line: 5 },
      { target: 'Depois', text: '`[[código]]` e', line: 10 },
      { target: 'Citado', text: '', line: 11 },
      { target: 'A', text: 'e [[B]]', line: 12 },
    ])
  })

  it('stops at the limit and reads CRLF', () => {
    const many = Array.from({ length: MAX_TRACK_ITEMS + 3 }, (_, i) => `- [[n${String(i)}]]`).join(
      '\r\n',
    )
    const items = readTrackItems(many)
    expect(items).toHaveLength(MAX_TRACK_ITEMS)
    expect(items[0]).toEqual({ target: 'n0', text: '', line: 0 })
  })
})

describe('createTrack', () => {
  it('writes a track with an id and its items, under a unique name', async () => {
    const fs = createMemoryVaultFS()
    const first = await createTrack(
      fs,
      'Grafos: do zero',
      ['Grafos', 'problems/Dois/problem'],
      new Date(0),
    )
    expect(first.path).toBe('tracks/Grafos do zero.md')
    expect(isTrackPath(first.path)).toBe(true)
    const text = (await fs.readText(first.path)).text
    const { frontmatterRaw, body } = splitFrontmatter(text)
    expect(readFrontmatter(frontmatterRaw)).toMatchObject({
      id: first.id,
      type: 'track',
      title: 'Grafos: do zero',
    })
    expect(readTrackItems(body).map((item) => item.target)).toEqual([
      'Grafos',
      'problems/Dois/problem',
    ])
    const second = await createTrack(fs, 'Grafos: do zero')
    expect(second.path).toBe('tracks/Grafos do zero 2.md')
    await expect(createTrack(fs, '###')).rejects.toBeInstanceOf(VaultFsError)
    await expect(createTrack(fs, 'X', ['a|b'])).rejects.toBeInstanceOf(TrackInputError)
    expect(isTrackPath('tracks/a.txt')).toBe(false)
    expect(isTrackPath('Tracks/sub/a.md')).toBe(true)
    expect(isTrackPath('notes/a.md')).toBe(false)
  })
})

describe('rewriteTrackItems', () => {
  const body = [
    'Uma trilha de grafos.',
    '',
    '## Semana 1',
    '- [[Grafos|O que é]] — ler antes',
    '  - [[BFS]]',
    '',
    '## Semana 2',
    '- [[Dijkstra]]',
    '',
  ].join('\n')

  it('puts the new order where the first item was, keeping kept lines as written', () => {
    const next = rewriteTrackItems(body, [{ line: 7 }, { line: 3 }, { target: 'Heap' }])
    expect(next).toBe(
      [
        'Uma trilha de grafos.',
        '',
        '## Semana 1',
        '- [[Dijkstra]]',
        '- [[Grafos|O que é]] — ler antes',
        '- [[Heap]]',
        '',
        '## Semana 2',
        '',
      ].join('\n'),
    )
    expect(readTrackItems(next).map((item) => item.target)).toEqual(['Dijkstra', 'Grafos', 'Heap'])
  })

  it('adds a list after the text when there was none, and leaves the body alone for nothing', () => {
    expect(rewriteTrackItems('Só texto.\n', [{ target: 'A' }, { target: 'B' }])).toBe(
      'Só texto.\n\n- [[A]]\n- [[B]]\n',
    )
    expect(rewriteTrackItems('', [{ target: 'A' }])).toBe('- [[A]]\n')
    expect(rewriteTrackItems('Só texto.\n', [])).toBe('Só texto.\n')
  })

  it('refuses a kept line that is not an item, or a target a link cannot hold', () => {
    expect(() => rewriteTrackItems(body, [{ line: 0 }])).toThrow(TrackInputError)
    expect(() => rewriteTrackItems(body, [{ target: 'a]]b' }])).toThrow(TrackInputError)
  })
})

describe('editing the items of a track', () => {
  it('writes exactly the text a preview composes from the rewritten body', async () => {
    const fs = createMemoryVaultFS()
    const created = await createTrack(fs, 'Plano', ['A', 'B'])
    const note = await readNote(fs, created.path)
    const body = rewriteTrackItems(note.body, [{ line: 1 }, { target: 'C' }, { line: 0 }])
    const shown = composedNoteText(note, body)
    const saved = await saveNoteBody(fs, note, body)
    expect(saved.status).toBe('saved')
    expect((await fs.readText(created.path)).text).toBe(shown)
    expect(readTrackItems(splitFrontmatter(shown).body).map((item) => item.target)).toEqual([
      'B',
      'C',
      'A',
    ])
  })
})
