import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { readOnly } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { VaultIndexHandle } from './types'

// The catalog: what the palette finds besides notes (problems, courses, their lessons, packs of
// cards, roadmaps, readings), each with its title and where it opens, read from the index's picture only.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const fast: IndexOptions = {
  settleMs: 0,
  maxSettleMs: 0,
  saveDelayMs: 0,
  retryDelayMs: 5,
  progressIntervalMs: 0,
}

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function start(fs: VaultFS) {
  const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), fast)
  open.push(index)
  await whenIdle(index)
  return index
}

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  const files: Record<string, string> = {
    'problems/two-sum/problem.md': '---\ntype: problem\nid: P1\ntitle: Soma de dois\n---\nTexto.\n',
    // No title: the folder's name.
    'problems/sem-titulo/problem.md': '---\ntype: problem\nid: P2\n---\nTexto.\n',
    'courses/grafos/course.md': [
      '---',
      'type: course',
      'id: C1',
      'title: Grafos',
      '---',
      '- [[01-intro|Introdução]]',
      '## Percursos',
      '- [[02-largura]]',
      '- [[03-pendente|Ainda não escrita]]',
      '',
    ].join('\n'),
    'courses/grafos/01-intro.md': '---\ntype: lesson\nid: L1\ncourse: C1\n---\nTexto.\n',
    'courses/grafos/02-largura.md':
      '---\ntype: lesson\nid: L2\ncourse: C1\ntitle: Busca em largura\n---\nTexto.\n',
    'flashcards/Programação/Python/deck.md':
      '---\ntype: deck\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K7\ntitle: Python básico\n---\n',
    'flashcards/Solto/deck.md': '---\ntype: deck\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K8\n---\n',
    'tracks/backend.md': '---\ntype: track\nid: T1\ntitle: Backend\ncategory: Web\n---\n## Base\n',
    'tracks/sem-titulo.md': '---\ntype: track\nid: T2\n---\n## Base\n',
    'notes/comum.md': '# Uma nota comum\n',
    // A reading is known by its frontmatter, wherever it is; no title: the file's name.
    'notes/artigo.md': '---\ntype: reading\nstatus: lendo\n---\nAnotações.\n',
    'reading/redes.md': '---\ntype: reading\ntitle: Redes de computadores\n---\n',
  }
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  return fs
}

describe('catalog', () => {
  it('lists problems, courses, written lessons, packs, roadmaps and readings, with their titles', async () => {
    const index = await start(await sample())
    expect(await index.catalog()).toEqual([
      { kind: 'course', path: 'courses/grafos/course.md', dir: 'courses/grafos', title: 'Grafos' },
      {
        kind: 'lesson',
        path: 'courses/grafos/01-intro.md',
        dir: 'courses/grafos',
        target: '01-intro',
        title: 'Introdução',
        context: 'Grafos',
      },
      {
        kind: 'lesson',
        path: 'courses/grafos/02-largura.md',
        dir: 'courses/grafos',
        target: '02-largura',
        title: 'Busca em largura',
        context: 'Grafos › Percursos',
      },
      {
        kind: 'deck',
        path: 'flashcards/Programação/Python/deck.md',
        dir: 'flashcards/Programação/Python',
        title: 'Python básico',
        context: 'Programação',
      },
      { kind: 'deck', path: 'flashcards/Solto/deck.md', dir: 'flashcards/Solto', title: 'Solto' },
      { kind: 'reading', path: 'notes/artigo.md', title: 'artigo' },
      {
        kind: 'problem',
        path: 'problems/sem-titulo/problem.md',
        dir: 'problems/sem-titulo',
        title: 'sem-titulo',
      },
      {
        kind: 'problem',
        path: 'problems/two-sum/problem.md',
        dir: 'problems/two-sum',
        title: 'Soma de dois',
      },
      { kind: 'reading', path: 'reading/redes.md', title: 'Redes de computadores' },
      { kind: 'roadmap', path: 'tracks/backend.md', title: 'Backend', context: 'Web' },
      { kind: 'roadmap', path: 'tracks/sem-titulo.md', title: 'sem-titulo' },
    ])
  })

  it('follows the vault: a removed problem and a renamed course leave it', async () => {
    const fs = await sample()
    const index = await start(fs)
    await fs.remove('problems/two-sum/problem.md')
    await fs.write(
      'courses/grafos/course.md',
      '---\ntype: course\nid: C1\ntitle: Grafos e árvores\n---\n- [[01-intro|Introdução]]\n',
    )
    await whenIdle(index)
    const catalog = await index.catalog()
    expect(catalog.some((entry) => entry.path === 'problems/two-sum/problem.md')).toBe(false)
    expect(catalog.filter((entry) => entry.kind === 'course').map((entry) => entry.title)).toEqual([
      'Grafos e árvores',
    ])
    expect(catalog.filter((entry) => entry.kind === 'lesson').map((entry) => entry.path)).toEqual([
      'courses/grafos/01-intro.md',
    ])
  })

  it('reads nothing but the picture and writes nothing', async () => {
    const guarded = readOnly(await sample())
    const index = await start(guarded.fs)
    await index.catalog()
    expect(guarded.attempts).toEqual([])
  })
})
