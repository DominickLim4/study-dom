import { describe, expect, it } from 'vitest'
import { readRoadmap, serializeRoadmap } from '@/vault'
import { parseMarkdown, serializeMarkdown } from './codec'

// A track is a note: it can be opened in the note editor, which writes the body through this
// codec. Whatever the codec changes in the text, the roadmap must read the same afterwards.

const ROADMAP = [
  'Do primeiro script a programas.',
  '',
  '## Fundamentos',
  '',
  'Variáveis, tipos e controle de fluxo.',
  '',
  '- [[Variáveis e tipos]] — ler primeiro',
  '- [Tutorial oficial](https://docs.python.org/3/)',
  '- Controle de fluxo',
  '  Condicionais e laços.',
  '',
  '  Mais um parágrafo.',
  '  - [[Condicionais|Se e senão]]',
  '  - Laços',
  '- Tipos básicos ^tipos',
  '',
  '## Funções ^fn',
  '',
  '```py',
  '## não é bloco',
  '```',
  '',
  '```roadmap',
  'version 1',
  'node tipos side=left x=-420 y=40',
  'edge tipos -> fn dotted',
  '```',
  '',
].join('\n')

describe('a roadmap through the note editor', () => {
  it('reads the same after the codec writes it', () => {
    const roundTrip = (text: string) => serializeMarkdown(parseMarkdown(text))
    const before = readRoadmap(ROADMAP)
    const once = roundTrip(ROADMAP)
    expect(readRoadmap(once).roadmap).toEqual(before.roadmap)
    const written = serializeRoadmap(before.roadmap)
    expect(readRoadmap(roundTrip(written)).roadmap).toEqual(before.roadmap)
  })
})
