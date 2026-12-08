import { describe, expect, it } from 'vitest'
import type { VaultFS } from '@/platform/types'
import { readNote } from '@/vault/notes'
import { roadmapCategoryOf } from '@/vault/roadmap-categories'
import { readRoadmap } from '@/vault/roadmap-format'
import { ToolInputError } from './errors'
import { createRoadmapInput, type CreateRoadmapInput } from './inputs'
import { createRoadmap, getRoadmap, listRoadmaps } from './roadmaps'
import { memoryVault, sourceOf, vaultFiles } from './testing/memory-vault'
import { withVault } from './vault'

const GIT: CreateRoadmapInput = {
  title: 'Git do zero',
  description: 'Do primeiro commit ao trabalho em equipe.',
  category: 'Ferramentas',
  blocks: [
    {
      title: 'Fundamentos',
      text: 'O que é controle de versão e como o Git guarda o histórico.',
      topics: [
        { title: 'Instalação e configuração' },
        {
          title: 'Commits e o histórico',
          text: 'Cada commit é uma foto do projeto.',
          subtopics: [{ title: 'Mensagens de commit' }],
        },
      ],
      resources: [{ title: 'Pro Git', url: 'https://git-scm.com/book/pt-br/v2' }],
      references: [{ title: 'Heap binário' }],
    },
    {
      title: 'Branches',
      topics: [{ title: 'Criar e trocar de branch' }, { title: 'Merge e conflitos' }],
    },
  ],
}

async function seeded(): Promise<VaultFS> {
  const fs = await memoryVault()
  await fs.write('notes/Heap binário.md', '# Heap\n\nUma árvore.\n')
  await fs.write(
    'courses/Python/course.md',
    '---\ntype: course\nid: C1\ntitle: "Python do zero"\n---\n## Base\n\n- [[01-intro|Introdução]]\n',
  )
  return fs
}

function create(fs: VaultFS, input: unknown) {
  return withVault(sourceOf(fs), (vault) => createRoadmap(vault, createRoadmapInput.parse(input)))
}

describe('create_roadmap', () => {
  it('writes the roadmap the app reads: blocks, topics, subtopics, resources, references and category', async () => {
    const fs = await seeded()
    const result = await create(fs, GIT)
    expect(result.path).toBe('tracks/Git do zero.md')
    expect(result.text).toContain('tracks/Git do zero.md')

    const note = await readNote(fs, 'tracks/Git do zero.md')
    const whole = (await fs.readText('tracks/Git do zero.md')).text
    expect(whole).toMatch(/^---\ntype: track\nid: [0-9A-Z]{26}\ntitle: "Git do zero"\n/u)
    expect(roadmapCategoryOf(whole)).toBe('Ferramentas')
    const reading = readRoadmap(note.body)
    expect(reading).toMatchObject({ format: 'roadmap', editable: true, problems: [] })
    const { roadmap } = reading
    expect(roadmap.description).toBe('Do primeiro commit ao trabalho em equipe.')
    expect(roadmap.nodes.map((node) => [node.title, node.kind, node.parent])).toEqual([
      ['Fundamentos', 'main', undefined],
      ['Instalação e configuração', 'topic', 'fundamentos'],
      ['Commits e o histórico', 'topic', 'fundamentos'],
      ['Mensagens de commit', 'topic', 'commits-e-o-historico'],
      ['Branches', 'main', undefined],
      ['Criar e trocar de branch', 'topic', 'branches'],
      ['Merge e conflitos', 'topic', 'branches'],
    ])
    const [fundamentos] = roadmap.nodes
    expect(fundamentos?.resources).toEqual([
      { title: 'Pro Git', url: 'https://git-scm.com/book/pt-br/v2' },
    ])
    expect(fundamentos?.links).toEqual([{ target: 'Heap binário' }])
    expect(roadmap.nodes[2]?.body).toBe('Cada commit é uma foto do projeto.')
  })

  it('is listed and read back by the other tools', async () => {
    const fs = await seeded()
    await create(fs, GIT)
    const listed = await withVault(sourceOf(fs), (vault) => listRoadmaps(vault))
    expect(listed.text).toContain('Git do zero')
    expect(listed.text).toContain('tracks/Git do zero.md')
    expect(listed.text).toContain('Ferramentas')
    for (const roadmap of ['Git do zero', 'tracks/Git do zero.md']) {
      const got = await withVault(sourceOf(fs), (vault) => getRoadmap(vault, { roadmap }))
      expect(got.text).toContain('## Fundamentos')
      expect(got.text).toContain('Mensagens de commit')
      expect(got.text).toContain('https://git-scm.com/book/pt-br/v2')
      expect(got.text).toContain('[[Heap binário]]')
    }
  })

  it('links a course by its folder name and a note by path', async () => {
    const fs = await seeded()
    await create(fs, {
      title: 'Python',
      blocks: [
        { title: 'Base', references: [{ path: 'courses/Python' }] },
        { title: 'Estruturas', references: [{ path: 'notes/Heap binário.md', note: 'ler antes' }] },
      ],
    })
    const reading = readRoadmap((await readNote(fs, 'tracks/Python.md')).body)
    expect(reading.roadmap.nodes.map((node) => node.links)).toEqual([
      [{ target: 'Python' }],
      [{ target: 'Heap binário', note: 'ler antes' }],
    ])
  })

  it('refuses a reference that names nothing, suggesting close titles, and writes nothing', async () => {
    const fs = await seeded()
    const before = await vaultFiles(fs)
    const failure = await create(fs, {
      title: 'X',
      blocks: [{ title: 'A', references: [{ title: 'Heap binario!' }] }, { title: 'B' }],
    }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toContain('Heap binário')
    await expect(
      create(fs, {
        title: 'X',
        blocks: [{ title: 'A', references: [{ path: '../fora.md' }] }, { title: 'B' }],
      }),
    ).rejects.toBeInstanceOf(ToolInputError)
    expect(await vaultFiles(fs)).toEqual(before)
  })

  it('gives a second roadmap with the same title the next free name, never replacing the first', async () => {
    const fs = await seeded()
    await create(fs, GIT)
    const first = (await fs.readText('tracks/Git do zero.md')).text
    const second = await create(fs, GIT)
    expect(second.path).toBe('tracks/Git do zero 2.md')
    expect((await fs.readText('tracks/Git do zero.md')).text).toBe(first)
  })

  it('sidesteps a file another writer creates between the listing and the write (R2)', async () => {
    const base = await seeded()
    let raced = false
    const fs: VaultFS = {
      ...base,
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: async (path, data, opts) => {
        if (!raced && path === 'tracks/Git do zero.md') {
          raced = true
          await base.write(path, 'escrito pelo app\n')
        }
        return base.write(path, data, opts)
      },
    }
    const result = await create(fs, GIT)
    expect(result.path).toBe('tracks/Git do zero 2.md')
    expect((await base.readText('tracks/Git do zero.md')).text).toBe('escrito pelo app\n')
  })

  it('keeps hostile titles inside tracks/ under a usable name (R1)', async () => {
    const fs = await seeded()
    const blocks = [{ title: 'A' }, { title: 'B' }]
    const names = []
    for (const title of ['../../etc/passwd', 'CON', '.escondido', 'a/b\\c:d*e?f']) {
      names.push((await create(fs, { title, blocks })).path)
    }
    expect(names).toEqual([
      'tracks/etc passwd.md',
      'tracks/CON_.md',
      'tracks/escondido.md',
      'tracks/a b c d e f.md',
    ])
    await expect(create(fs, { title: '???', blocks })).rejects.toBeInstanceOf(ToolInputError)
    const paths = Object.keys(await vaultFiles(fs))
    expect(paths.every((path) => !path.startsWith('tracks/') || path.split('/').length === 2)).toBe(
      true,
    )
  })

  it('turns block text that would read as structure into an error the model can act on', async () => {
    const fs = await seeded()
    const before = await vaultFiles(fs)
    const failure = await create(fs, {
      title: 'Estrutura',
      blocks: [{ title: 'A', text: 'Veja:\n\n- um item\n- outro' }, { title: 'B' }],
    }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toMatch(/topics/u)
    expect(await vaultFiles(fs)).toEqual(before)
  })
})

describe('create_roadmap input (R1)', () => {
  const ok = { title: 'T', blocks: [{ title: 'A' }, { title: 'B' }] }
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ title: `B${String(index)}` }))

  it.each([
    ['an unknown key', { ...ok, extra: 1 }],
    [
      'an unknown key in a block',
      { ...ok, blocks: [{ title: 'A', color: 'red' }, { title: 'B' }] },
    ],
    ['no blocks', { ...ok, blocks: [] }],
    ['31 blocks', { ...ok, blocks: many(31) }],
    [
      'a javascript: address',
      {
        ...ok,
        blocks: [
          { title: 'A', resources: [{ title: 'x', url: 'javascript:alert(1)' }] },
          { title: 'B' },
        ],
      },
    ],
    [
      'a data: address',
      {
        ...ok,
        blocks: [
          { title: 'A', resources: [{ title: 'x', url: 'data:text/html,<b>' }] },
          { title: 'B' },
        ],
      },
    ],
    [
      'an address with spaces',
      {
        ...ok,
        blocks: [
          { title: 'A', resources: [{ title: 'x', url: 'https://a.b/c d' }] },
          { title: 'B' },
        ],
      },
    ],
    ['a huge description', { ...ok, description: 'x'.repeat(5000) }],
    ['a huge title', { ...ok, title: 'x'.repeat(201) }],
    ['a title on two lines', { ...ok, title: 'a\nb' }],
    ['a control character', { ...ok, title: 'a\u0000b' }],
    ['a right-to-left override', { ...ok, title: 'a\u202Eb' }],
    ['an empty title', { ...ok, title: '   ' }],
    [
      'a reference with both path and title',
      {
        ...ok,
        blocks: [{ title: 'A', references: [{ path: 'a.md', title: 'a' }] }, { title: 'B' }],
      },
    ],
    ['an empty reference', { ...ok, blocks: [{ title: 'A', references: [{}] }, { title: 'B' }] }],
  ])('refuses %s', (_case, input) => {
    expect(createRoadmapInput.safeParse(input).success).toBe(false)
  })

  it('accepts 30 blocks', () => {
    expect(createRoadmapInput.safeParse({ ...ok, blocks: many(30) }).success).toBe(true)
  })

  it('refuses an invalid category before writing', async () => {
    const fs = await seeded()
    await expect(create(fs, { ...ok, category: 'Back/End' })).rejects.toBeInstanceOf(ToolInputError)
    expect(Object.keys(await vaultFiles(fs)).some((path) => path.startsWith('tracks/'))).toBe(false)
  })
})

describe('get_roadmap', () => {
  it('says how to find a roadmap that is not there', async () => {
    const fs = await seeded()
    await create(fs, GIT)
    const failure = await withVault(sourceOf(fs), (vault) =>
      getRoadmap(vault, { roadmap: 'Git do zer' }),
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ToolInputError)
    expect((failure as Error).message).toContain('Git do zero')
  })
})
