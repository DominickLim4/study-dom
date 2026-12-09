import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { expectUntouched } from '@/vault/testing/fs-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexCache, VaultIndexHandle } from './types'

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

async function vault(contents: Record<VaultPath, string>): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  return fs
}

async function start(fs: VaultFS, cache: IndexCache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

const READING = (fields: string, body = '') => `---\ntype: reading\n${fields}\n---\n${body}`

describe('index: readings', () => {
  it('lists every note with `type: reading`, wherever it is, by path', async () => {
    const fs = await vault({
      'reading/Artigo.md': READING(
        'id: 01JEREADING00000000000000A\ntitle: "Um artigo"\nurl: "https://exemplo.com/a"\nkind: artigo\nstatus: lendo\nadded: 2026-12-01',
        'Minha anotação.\n',
      ),
      'notes/Livro.md': READING('kind: livro'),
      'notes/Comum.md': '---\nurl: "https://exemplo.com"\n---\n',
    })
    const index = await start(fs)
    expect(await index.readings()).toEqual([
      {
        path: 'notes/Livro.md',
        title: 'Livro',
        kind: 'livro',
        status: 'quero',
        issues: [],
        size: expect.any(Number) as number,
        mtime: expect.any(Number) as number,
      },
      {
        path: 'reading/Artigo.md',
        title: 'Um artigo',
        id: '01JEREADING00000000000000A',
        url: 'https://exemplo.com/a',
        kind: 'artigo',
        status: 'lendo',
        added: '2026-12-01',
        issues: [],
        size: expect.any(Number) as number,
        mtime: expect.any(Number) as number,
      },
    ])
  })

  it('never hands out a link that is not http(s)', async () => {
    const fs = await vault({
      'reading/A.md': READING('url: "javascript:alert(document.cookie)"'),
      'reading/B.md': READING("url: 'data:text/html,<b>x</b>'"),
    })
    const readings = await (await start(fs)).readings()
    expect(readings.map((reading) => reading.url)).toEqual([undefined, undefined])
    expect(readings.map((reading) => reading.issues[0]?.field)).toEqual(['url', 'url'])
  })

  it('keeps a reading through the cache, and follows a change of state', async () => {
    const cache = createMemoryIndexCache()
    const fs = await vault({ 'reading/A.md': READING('status: quero') })
    const first = await start(fs, cache)
    expect((await first.readings())[0]?.status).toBe('quero')
    first.dispose()
    const second = await start(fs, cache)
    expect((await second.readings())[0]?.status).toBe('quero')
    await fs.write('reading/A.md', READING('status: lido'))
    await whenIdle(second)
    await new Promise((resolve) => setTimeout(resolve, 20))
    await whenIdle(second)
    expect((await second.readings())[0]?.status).toBe('lido')
  })

  it('is a note like any other: in the notes, the search and the links', async () => {
    const fs = await vault({
      'reading/Artigo.md': READING('title: "Um artigo"', 'Sobre [[Grafos]] e filas.\n'),
      'notes/Grafos.md': 'Texto.\n',
    })
    const index = await start(fs)
    expect((await index.notes()).map((note) => note.path)).toContain('reading/Artigo.md')
    expect((await index.search('filas')).map((hit) => hit.path)).toEqual(['reading/Artigo.md'])
    expect((await index.backlinks('notes/Grafos.md')).map((link) => link.from)).toEqual([
      'reading/Artigo.md',
    ])
  })
})

describe('index: vault health', () => {
  it('reads nothing and writes nothing to answer', async () => {
    const fs = await vault({ 'notes/A.md': '[[Nada]]\n' })
    const index = await start(fs)
    await expectUntouched(fs, () => index.health())
  })

  it('finds broken links with their line, orphans, cards, empty files, problems, items and readings', async () => {
    const fs = await vault({
      'notes/A.md': 'Primeira linha\n\nver [[B]] e [[Sumida]]\n',
      'notes/B.md': 'Ligada.\n',
      'notes/Solta.md': 'Ninguém me liga.\n',
      'notes/Cartões.md':
        '[[B]]\n\n```card\nid: c1\nfront: F\nback: V\n```\n\n```card\nid: c2\nfront: F\n```\n',
      'notes/Cópia.md': '[[B]]\n\n```card\nid: c1\nfront: F\nback: V\n```\n',
      'notes/Vazia.md': '',
      'daily/2026-12-06.md': 'Hoje.\n',
      'blog/Post.md': '---\ntype: post\n---\nOi.\n',
      'problems/two-sum/problem.md':
        '---\ntype: problem\ntitle: Two sum\ndifficulty: impossível\n---\n',
      'tracks/Python.md': '---\ntype: track\ntitle: Python\n---\n- [[B]]\n- [[Inexistente]]\n',
      'reading/Ruim.md': READING('title: "Ruim"\nurl: "javascript:alert(1)"'),
    })
    const index = await start(fs)
    const report = await index.health()
    const byKind = Object.fromEntries(report.groups.map((group) => [group.kind, group.findings]))
    expect(byKind['broken-link']).toEqual([
      {
        kind: 'broken-link',
        path: 'notes/A.md',
        title: 'A',
        target: 'Sumida',
        embed: false,
        line: 2,
        occurrence: 0,
        context: 'ver B e Sumida',
      },
    ])
    expect(byKind['orphan']).toEqual([{ kind: 'orphan', path: 'notes/Solta.md', title: 'Solta' }])
    expect(byKind['broken-card']).toMatchObject([{ path: 'notes/Cartões.md', line: 8 }])
    expect(byKind['duplicate-card']).toMatchObject([
      {
        id: 'c1',
        sources: [
          { path: 'notes/Cartões.md', line: 2 },
          { path: 'notes/Cópia.md', line: 2 },
        ],
      },
    ])
    expect(byKind['empty-file']).toEqual([
      { kind: 'empty-file', path: 'notes/Vazia.md', title: 'Vazia.md' },
    ])
    expect(byKind['problem']).toMatchObject([{ dir: 'problems/two-sum', title: 'Two sum' }])
    expect(byKind['track-item']).toMatchObject([
      { path: 'tracks/Python.md', title: 'Python', target: 'Inexistente' },
    ])
    expect(byKind['reading']).toMatchObject([{ path: 'reading/Ruim.md', title: 'Ruim' }])
  })

  it('is calm for a vault where everything is in place', async () => {
    const fs = await vault({
      'notes/A.md': '[[B]]\n',
      'notes/B.md': 'Texto.\n',
      'daily/2026-12-06.md': 'Hoje.\n',
    })
    expect(await (await start(fs)).health()).toEqual({ groups: [], total: 0 })
  })

  const QUIZ = (id: string) =>
    `\`\`\`quiz\nid: ${id}\nquestion: Pergunta ${id}\noptions: [a, b]\nanswer: 0\n\`\`\`\n`

  it('is calm with a bank of questions: a topic is no loose note, its broken quiz is in Questões', async () => {
    const fs = await vault({
      'notes/A.md': '[[B]]\n',
      'notes/B.md': 'Texto.\n',
      'questions/Redes/TCP.md': `# TCP\n\n${QUIZ('q-1')}\n\`\`\`quiz\nid: q-2\nquestion: quebrada\n\`\`\`\n`,
      'questions/Crase.md': `# Crase\n\n${QUIZ('q-3')}`,
    })
    const index = await start(fs)
    // The broken quiz is there, and Questões is where it is told.
    expect((await index.questions()).topics[1]?.broken).toHaveLength(1)
    expect(await index.health()).toEqual({ groups: [], total: 0 })
  })

  it("still reports a topic's broken link, broken card and emptiness", async () => {
    const fs = await vault({
      'questions/Redes.md': `# Redes\n\nVer [[Sumida]].\n\n${QUIZ('q-1')}\n\`\`\`card\nid: c-1\nfront: F\n\`\`\`\n`,
      'questions/Vazio.md': '',
    })
    const report = await (await start(fs)).health()
    expect(report.groups.map((group) => [group.kind, group.count])).toEqual([
      ['broken-link', 1],
      ['broken-card', 1],
      ['empty-file', 1],
    ])
  })
})
