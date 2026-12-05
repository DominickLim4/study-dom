import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'

// A course stores a lesson's images in its own folder and gives the lesson an embed relative to it
// (see storeCourseImage): the editor must read it as an image embed and write it back as written.

describe('a lesson image embed', () => {
  it.each([
    '![[./assets/Captura de tela.png]]',
    '![[../assets/diagrama 2.svg]]',
    'Antes ![[./assets/a.gif]] depois.',
  ])('round-trips %s', (line) => {
    const body = `# Aula\n\n${line}\n`
    const doc = parseMarkdown(body)
    expect(serializeMarkdown(doc)).toBe(body)
    const embeds = JSON.stringify(doc).match(/"embed":true/gu) ?? []
    expect(embeds).toHaveLength(1)
    expect(JSON.stringify(doc)).toContain('"type":"wikiLink"')
  })
})
