import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import {
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
  type WriteOptions,
} from '@/platform/types'
import { extractWikiLinks } from './links'
import { DailyAppendError, appendExplanation, explanationSection } from './explanations'
import { captureTask } from './tasks'

// "Explicar de memória" › "Guardar": what the person wrote is added to today's daily note, under a
// heading that links to the note explained. Nothing else of the daily note changes.

const NOW = new Date(2026, 11, 6, 14, 30)
const DAILY = 'daily/2026-12-06.md'

async function text(fs: VaultFS, path: VaultPath = DAILY): Promise<string> {
  return (await fs.readText(path)).text
}

describe('explanationSection', () => {
  it('is a heading linking to the note, a blank line and the text', () => {
    expect(explanationSection('Árvores', 'Uma árvore tem n - 1 arestas.')).toBe(
      '## Explicado de memória: [[Árvores]]\n\nUma árvore tem n - 1 arestas.\n',
    )
  })

  it('trims the text and writes its line breaks as LF', () => {
    expect(explanationSection('notes/Pilha', '\n  Primeiro.\r\n\r\nSegundo.  \n\n')).toBe(
      '## Explicado de memória: [[notes/Pilha]]\n\nPrimeiro.\n\nSegundo.\n',
    )
  })

  it('refuses empty text and a target a link cannot hold', () => {
    expect(() => explanationSection('Árvores', ' \n ')).toThrow(RangeError)
    expect(() => explanationSection('A|B', 'x')).toThrow(RangeError)
    expect(() => explanationSection('', 'x')).toThrow(RangeError)
  })
})

describe('appendExplanation', () => {
  it("creates today's daily note when it is missing, with the section as its body", async () => {
    const fs = createMemoryVaultFS()
    const result = await appendExplanation(fs, 'Árvores', 'Lembro que não tem ciclos.', NOW)
    expect(result.path).toBe(DAILY)
    const written = await text(fs)
    expect(written).toMatch(/^---\nid: [0-9A-Z]{26}\ncreated: .+\n---\n/u)
    expect(
      written.endsWith('---\n## Explicado de memória: [[Árvores]]\n\nLembro que não tem ciclos.\n'),
    ).toBe(true)
  })

  it('adds the section after what the daily note holds, a blank line apart', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, '---\nid: d\n---\n- [ ] tarefa\nTexto solto')
    await appendExplanation(fs, 'Grafos', 'BFS usa fila.', NOW)
    expect(await text(fs)).toBe(
      '---\nid: d\n---\n- [ ] tarefa\nTexto solto\n\n## Explicado de memória: [[Grafos]]\n\nBFS usa fila.\n',
    )
  })

  it('keeps the line breaks the daily note uses', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\r\n')
    await appendExplanation(fs, 'Grafos', 'Um.\nDois.', NOW)
    expect(await text(fs)).toBe(
      'Manhã.\r\n\r\n## Explicado de memória: [[Grafos]]\r\n\r\nUm.\r\nDois.\r\n',
    )
  })

  it('appends to the newer version when the daily note changed in between', async () => {
    const base = createMemoryVaultFS()
    await base.write(DAILY, 'Antes.\n')
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async write(path: string, data: string | Uint8Array, options?: WriteOptions): Promise<Stat> {
        if (!raced && path === DAILY) {
          raced = true
          await base.write(DAILY, 'Antes.\nOutra aba.\n')
        }
        return base.write(path, data, options)
      },
    }
    await appendExplanation(fs, 'Grafos', 'Fila.', NOW)
    expect(await text(base)).toBe(
      'Antes.\nOutra aba.\n\n## Explicado de memória: [[Grafos]]\n\nFila.\n',
    )
  })

  it('writes nothing when the daily note ends inside an open code block', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Antes.\n\n```js\nconst a = 1\n')
    await expect(appendExplanation(fs, 'Grafos', 'Fila.', NOW)).rejects.toBeInstanceOf(
      DailyAppendError,
    )
    expect(await text(fs)).toBe('Antes.\n\n```js\nconst a = 1\n')
  })

  it('says the daily note is what blocks the section when it ends open', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, '<!--\nnota escondida\n')
    const refused = await appendExplanation(fs, 'Grafos', 'Fila.', NOW).catch(
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(DailyAppendError)
    expect((refused as DailyAppendError).where).toBe('daily')
  })

  // Text that leaves a code block or a comment open would leave the daily note ending inside it:
  // every later section and task of the day would be swallowed. It is refused, and the person
  // closes it in the draft, which stays as written.
  it.each([
    ['a code block', 'Exemplo:\n\n```js\nconst a = 1'],
    ['a code block of tildes', '~~~~\nfila\n~~~'],
    // Read as text until a later '%%' closes it, swallowing what lies between.
    ['a comment', 'Visível.\n\n%%\nescondido'],
    ['an HTML comment', '<!--\nrascunho'],
  ])('refuses text that leaves %s open, writing nothing', async (_kind, open) => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\n')
    const refused = await appendExplanation(fs, 'Grafos', open, NOW).catch(
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(DailyAppendError)
    expect((refused as DailyAppendError).where).toBe('text')
    expect(await text(fs)).toBe('Manhã.\n')
  })

  it.each([
    ['a closed comment', 'Antes.\n\n%%\noculto\n%%\n\nDepois.'],
    ["a '%%' inside a line", 'Resto: a %% b.'],
    ['a code block a list item ends', '- passo:\n\n  ```py\n  fila = []'],
  ])('keeps text with %s', async (_kind, closed) => {
    const fs = createMemoryVaultFS()
    await appendExplanation(fs, 'Grafos', closed, NOW)
    expect(await text(fs)).toContain(`[[Grafos]]\n\n${closed}\n`)
  })

  it('creates no daily note for text it refuses', async () => {
    const fs = createMemoryVaultFS()
    await expect(appendExplanation(fs, 'Grafos', '```\naberto', NOW)).rejects.toBeInstanceOf(
      DailyAppendError,
    )
    expect(await fs.stat(DAILY)).toBeNull()
  })

  it('keeps a closed code block as written, and the day goes on after it', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, 'Manhã.\n')
    await expect(appendExplanation(fs, 'Grafos', '```\naberto', NOW)).rejects.toBeInstanceOf(
      DailyAppendError,
    )
    await appendExplanation(fs, 'Grafos', '```\nfechado\n```', NOW)
    await appendExplanation(fs, 'Pilha', 'LIFO.', NOW)
    const task = await captureTask(fs, 'revisar grafos', {}, NOW)
    expect(await text(fs)).toBe(
      [
        'Manhã.',
        '',
        '## Explicado de memória: [[Grafos]]',
        '',
        '```',
        'fechado',
        '```',
        '',
        '## Explicado de memória: [[Pilha]]',
        '',
        'LIFO.',
        '- [ ] revisar grafos',
        '',
      ].join('\n'),
    )
    expect(task.raw).toBe('- [ ] revisar grafos')
    expect(extractWikiLinks(await text(fs)).map((link) => link.target)).toEqual(['Grafos', 'Pilha'])
  })

  it('reads back the link to the note in the section', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(DAILY, '> citação\n')
    await appendExplanation(fs, 'estudos/Grafos', 'Fila.', NOW)
    const links = extractWikiLinks(await text(fs))
    expect(links.map((link) => link.target)).toEqual(['estudos/Grafos'])
  })

  it('passes storage failures on, other than a change in between', async () => {
    const base = createMemoryVaultFS()
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      write: () => Promise.reject(new VaultFsError('unavailable', DAILY)),
    }
    await expect(appendExplanation(fs, 'Grafos', 'Fila.', NOW)).rejects.toBeInstanceOf(VaultFsError)
  })
})
