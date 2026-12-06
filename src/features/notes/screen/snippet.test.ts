import { describe, expect, it } from 'vitest'
import { noteSnippet, SNIPPET_READ_LIMIT } from './snippet'

const lines = (...parts: string[]) => parts.join('\n')

describe('noteSnippet', () => {
  it('is the first prose of the note, without frontmatter, title heading or Markdown marks', () => {
    const text = lines(
      '---',
      'id: 1',
      'marker: alta',
      '---',
      '# Limites',
      '',
      'O **limite** de uma função descreve [[Funções|o comportamento]] perto de um ponto.',
      '',
      '- item',
    )
    expect(noteSnippet(text)).toBe(
      'O limite de uma função descreve o comportamento perto de um ponto. item',
    )
  })

  it('leaves code blocks, images and task boxes out, and keeps later headings as words', () => {
    const text = lines(
      '```python',
      'print(1)',
      '```',
      '![[grafo.png]]',
      '## Ideia',
      '- [ ] revisar a prova',
      '> citação `inline`',
    )
    expect(noteSnippet(text)).toBe('Ideia revisar a prova citação inline')
  })

  it('cuts at a word, with an ellipsis, past the length asked for', () => {
    const long = 'palavra '.repeat(40)
    const snippet = noteSnippet(long, 30)
    expect(snippet.length).toBeLessThanOrEqual(31)
    expect(snippet.endsWith('…')).toBe(true)
    expect(snippet).not.toMatch(/\s…$/u)
  })

  it('leaves out a frontmatter longer than what is read for the excerpt', () => {
    const text = lines(
      '---',
      ...Array.from(
        { length: 200 },
        (_, at) => `campo${String(at)}: valor de exemplo ${String(at)}`,
      ),
      '---',
      'A prosa da nota.',
    )
    expect(text.indexOf('A prosa')).toBeGreaterThan(SNIPPET_READ_LIMIT)
    expect(noteSnippet(text)).toBe('A prosa da nota.')
  })

  it('is empty for a note with nothing written', () => {
    expect(noteSnippet('---\nid: 1\n---\n')).toBe('')
  })
})
