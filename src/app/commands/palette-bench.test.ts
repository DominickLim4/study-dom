import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { createIndex, createMemoryIndexCache, whenIdle, type CatalogEntry } from '@/vault'
import { paletteSections, type NoteRef } from './palette-results'

// Measurements, not checks: run with `VITE_INDEX_BENCH=1 npx vitest run --project unit
// --silent=false src/app/commands/palette-bench.test.ts`. A vault of 2,000 notes and some
// hundreds of other things: the index's catalog (asked once per opening of the palette) and the
// palette's lists for each keystroke.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const WORDS = ['grafos', 'heap', 'fila', 'pilha', 'árvore', 'busca', 'dijkstra', 'ordenação']
const word = (n: number) => WORDS[n % WORDS.length] ?? 'x'
const QUERIES = ['g', 'gr', 'gra', 'graf', 'grafos', 'busca em', 'arv', 'dijkstra 12', 'zzz']

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}
const round = (value: number) => Math.round(value * 100) / 100

describe.runIf(import.meta.env['VITE_INDEX_BENCH'] === '1')('palette benchmark (Node)', () => {
  it('finds among 2,000 notes and 650 other things', async () => {
    const fs = createMemoryVaultFS()
    for (let n = 0; n < 2000; n++) {
      await fs.write(`notes/${word(n)} ${String(n)}.md`, `# Nota ${String(n)}\n\nTexto.\n`)
    }
    for (let n = 0; n < 300; n++) {
      await fs.write(
        `problems/p${String(n)}/problem.md`,
        `---\ntype: problem\nid: P${String(n)}\ntitle: ${word(n)} ${String(n)}\n---\n`,
      )
    }
    for (let c = 0; c < 20; c++) {
      const outline = Array.from({ length: 10 }, (_, l) => `- [[l${String(l)}|Aula ${word(l)}]]`)
      await fs.write(
        `courses/c${String(c)}/course.md`,
        `---\ntype: course\nid: C${String(c)}\ntitle: Curso de ${word(c)} ${String(c)}\n---\n${outline.join('\n')}\n`,
      )
      for (let l = 0; l < 10; l++) {
        await fs.write(
          `courses/c${String(c)}/l${String(l)}.md`,
          `---\ntype: lesson\nid: L${String(c)}-${String(l)}\ncourse: C${String(c)}\n---\nTexto.\n`,
        )
      }
    }
    for (let n = 0; n < 100; n++) {
      await fs.write(
        `flashcards/Cat ${String(n % 5)}/d${String(n)}/deck.md`,
        `---\ntype: deck\nid: 01JE5Z1AXRQ2N4V6B8D0F2H${String(n).padStart(3, '0')}\ntitle: Pacote ${word(n)} ${String(n)}\n---\n`,
      )
    }
    for (let n = 0; n < 30; n++) {
      await fs.write(
        `tracks/r${String(n)}.md`,
        `---\ntype: track\nid: T${String(n)}\ntitle: Roadmap ${word(n)}\n---\n## Base\n`,
      )
    }
    const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), {
      settleMs: 0,
      maxSettleMs: 0,
    })
    await whenIdle(index)

    const catalogTimes: number[] = []
    let catalog: CatalogEntry[] = []
    for (let run = 0; run < 7; run++) {
      const started = performance.now()
      catalog = await index.catalog()
      catalogTimes.push(performance.now() - started)
    }
    const notes: NoteRef[] = (await index.notes()).map((note) => ({
      path: note.path,
      title: note.title,
    }))
    index.dispose()

    const base = {
      notes,
      catalog,
      recent: [],
      commands: [],
      hits: null,
      headings: { recent: 'r', titles: 't', commands: 'c', hits: 'h', create: 'n' },
    }
    // The first keystroke after opening builds the list of names once.
    const firstStarted = performance.now()
    paletteSections({ ...base, query: 'g' })
    const first = performance.now() - firstStarted
    const keystrokes: number[] = []
    for (let round = 0; round < 5; round++) {
      for (const query of QUERIES) {
        const started = performance.now()
        paletteSections({ ...base, query })
        keystrokes.push(performance.now() - started)
      }
    }
    const result = {
      notes: notes.length,
      catalog: catalog.length,
      catalogMedianMs: round(median(catalogTimes)),
      firstKeystrokeMs: round(first),
      keystrokeMedianMs: round(median(keystrokes)),
      keystrokeMaxMs: round(Math.max(...keystrokes)),
    }
    console.log('palette benchmark', result)
    expect(catalog.length).toBe(300 + 20 + 200 + 100 + 30)
  }, 120_000)
})
