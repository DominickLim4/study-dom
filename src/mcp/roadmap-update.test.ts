import { describe, expect, it } from 'vitest'
import type { VaultFS } from '@/platform/types'
import { frontmatterKeyValue } from '@/vault/frontmatter-edit'
import { readNote, splitFrontmatter } from '@/vault/notes'
import { roadmapCategoryOf } from '@/vault/roadmap-categories'
import { readRoadmap } from '@/vault/roadmap-format'
import { listTrash, restoreFromTrash } from '@/vault/trash'
import { ToolInputError, ToolStateError } from './errors'
import { createRoadmapInput, updateRoadmapInput, type CreateRoadmapInput } from './inputs'
import { updateRoadmap } from './roadmap-update'
import { createRoadmap, getRoadmap } from './roadmaps'
import { memoryVault, sourceOf } from './testing/memory-vault'
import { withVault } from './vault'

const NOW = new Date(Date.UTC(2026, 11, 9, 12))
const PATH = 'tracks/Git do zero.md'

const GIT: CreateRoadmapInput = {
  title: 'Git do zero',
  description: 'Do primeiro commit ao trabalho em equipe.',
  category: 'Ferramentas',
  blocks: [
    {
      title: 'Fundamentos',
      text: 'Como o Git guarda o histórico.',
      topics: [{ title: 'Instalação' }, { title: 'Commits', subtopics: [{ title: 'Mensagens' }] }],
      resources: [{ title: 'Pro Git', url: 'https://git-scm.com/book/pt-br/v2' }],
      references: [{ title: 'Heap binário' }],
    },
    { title: 'Branches', topics: [{ title: 'Merge' }] },
  ],
}

async function seeded(): Promise<VaultFS> {
  const fs = await memoryVault()
  await fs.write('notes/Heap binário.md', '# Heap\n')
  await withVault(sourceOf(fs), (vault) => createRoadmap(vault, createRoadmapInput.parse(GIT)))
  return fs
}

async function read(fs: VaultFS) {
  const shown = await withVault(sourceOf(fs), (vault) => getRoadmap(vault, { roadmap: PATH }))
  const revision = /Revisão: ([0-9a-f]{32})/u.exec(shown.text)?.[1]
  if (revision === undefined) throw new Error(`no revision in ${shown.text}`)
  return { revision, text: shown.text }
}

function update(fs: VaultFS, input: Record<string, unknown>) {
  return withVault(sourceOf(fs), (vault) =>
    updateRoadmap(vault, updateRoadmapInput.parse({ roadmap: PATH, ...input }), NOW),
  )
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a failure')
    },
    (error: unknown) => error,
  )
}

async function everything(fs: VaultFS): Promise<Record<string, string>> {
  const all: Record<string, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind === 'file') all[entry.path] = (await fs.readText(entry.path)).text
  }
  return all
}

async function roadmapOf(fs: VaultFS) {
  return readRoadmap((await readNote(fs, PATH)).body).roadmap
}

describe('get_roadmap for editing', () => {
  it('shows the revision and the key of every block', async () => {
    const fs = await seeded()
    const { text } = await read(fs)
    expect(text).toContain('## Fundamentos [chave: fundamentos]')
    expect(text).toContain('- Mensagens [chave: mensagens]')
  })
})

describe('update_roadmap', () => {
  it('changes title, category and blocks, keeping the keys of kept blocks and their layout (rule 4)', async () => {
    const fs = await seeded()
    // The person placed a block by hand in the app: its layout line must survive.
    const { text: file } = await fs.readText(PATH)
    await fs.write(PATH, file.replace('version 1\n', 'version 1\nnode merge side=left\n'))
    const idBefore = frontmatterKeyValue((await fs.readText(PATH)).text, 'id')
    const { revision } = await read(fs)

    const result = await update(fs, {
      revision,
      title: 'Git na prática',
      category: 'Ferramentas de trabalho',
      blocks: [
        { key: 'branches', title: 'Ramos', topics: [{ key: 'merge', title: 'Merge e rebase' }] },
        {
          key: 'fundamentos',
          title: 'Fundamentos',
          topics: [{ key: 'commits', title: 'Commits' }, { title: 'Stash' }],
        },
      ],
      removeBlocks: ['instalacao', 'mensagens'],
    })
    expect(result.path).toBe(PATH)
    expect(result.text).toContain('lixeira')

    const whole = (await fs.readText(PATH)).text
    expect(frontmatterKeyValue(whole, 'title')).toBe('Git na prática')
    expect(frontmatterKeyValue(whole, 'id')).toBe(idBefore)
    expect(roadmapCategoryOf(whole)).toBe('Ferramentas de trabalho')
    const roadmap = await roadmapOf(fs)
    expect(roadmap.nodes.map((node) => [node.key, node.title, node.parent ?? null])).toEqual([
      ['branches', 'Ramos', null],
      ['merge', 'Merge e rebase', 'branches'],
      ['fundamentos', 'Fundamentos', null],
      ['commits', 'Commits', 'fundamentos'],
      ['stash', 'Stash', 'fundamentos'],
    ])
    expect(roadmap.nodes[1]?.side).toBe('left')
    // Fields left out of a kept block stay as they were.
    const fundamentos = roadmap.nodes[2]
    expect(fundamentos?.body).toBe('Como o Git guarda o histórico.')
    expect(fundamentos?.links).toEqual([{ target: 'Heap binário' }])
    expect(fundamentos?.resources).toHaveLength(1)
    expect(roadmap.description).toBe('Do primeiro commit ao trabalho em equipe.')
  })

  it('never gives a new block the key of a removed one, so old marks do not move to it', async () => {
    const fs = await seeded()
    const { revision } = await read(fs)
    await update(fs, {
      revision,
      blocks: [{ key: 'fundamentos', title: 'Fundamentos' }, { title: 'Branches' }],
      removeBlocks: ['instalacao', 'commits', 'mensagens', 'merge'],
    })
    const keys = (await roadmapOf(fs)).nodes.map((node) => node.key)
    // "Branches" without a key matches the block of that title: the same block, the same key.
    expect(keys).toEqual(['fundamentos', 'branches'])

    const second = await read(fs)
    await update(fs, {
      revision: second.revision,
      blocks: [{ key: 'fundamentos', title: 'Fundamentos' }, { title: 'Merge' }],
      removeBlocks: ['branches'],
    })
    const after = (await roadmapOf(fs)).nodes.map((node) => node.key)
    expect(after[1]).not.toBe('branches')
  })

  it('keeps the version it replaces in the trash, restored beside the current one (rule 3)', async () => {
    const fs = await seeded()
    const old = (await fs.readText(PATH)).text
    const { revision } = await read(fs)
    await update(fs, { revision, title: 'Outro título' })
    const [item] = await listTrash(fs)
    expect(item?.originalPath).toBe(PATH)
    const restored = await restoreFromTrash(fs, item?.id ?? '')
    expect(restored).toBe('tracks/Git do zero 2.md')
    expect((await fs.readText(restored)).text).toBe(old)
  })

  it('refuses a stale revision and changes nothing (rule 1)', async () => {
    const fs = await seeded()
    const { revision } = await read(fs)
    const { text } = await fs.readText(PATH)
    await fs.write(PATH, text.replace('Como o Git', 'Como o Git (editado no app)'))
    const all = await everything(fs)
    const failure = await failureOf(update(fs, { revision, title: 'X' }))
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((failure as Error).message).toContain('get_roadmap')
    expect(await everything(fs)).toEqual(all)
  })

  it('never writes over a roadmap changed between its read and the write (rule 2)', async () => {
    const base = await seeded()
    const { revision } = await read(base)
    const fs: VaultFS = {
      list: (dir, opts) => base.list(dir, opts),
      stat: (path) => base.stat(path),
      readText: (path) => base.readText(path),
      readBytes: (path) => base.readBytes(path),
      rename: (from, to) => base.rename(from, to),
      remove: (path) => base.remove(path),
      watch: (on) => base.watch(on),
      write: async (path, data, opts) => {
        if (path === PATH) await base.write(PATH, 'do app\n')
        return base.write(path, data, opts)
      },
    }
    const failure = await failureOf(
      withVault(sourceOf(fs), (vault) =>
        updateRoadmap(
          vault,
          updateRoadmapInput.parse({ roadmap: PATH, revision, title: 'X' }),
          NOW,
        ),
      ),
    )
    expect(failure).toBeInstanceOf(ToolStateError)
    expect((await base.readText(PATH)).text).toBe('do app\n')
  })

  it('refuses to lose a block silently, and keys it does not know (rule 4)', async () => {
    const fs = await seeded()
    const { revision } = await read(fs)
    const all = await everything(fs)
    const cases: Record<string, unknown>[] = [
      { blocks: [{ title: 'Fundamentos' }, { title: 'Branches' }] },
      {
        blocks: [{ key: 'nada', title: 'A' }, { title: 'B' }],
        removeBlocks: ['fundamentos', 'instalacao', 'commits', 'mensagens', 'branches', 'merge'],
      },
      {
        blocks: [
          { key: 'branches', title: 'A' },
          { key: 'branches', title: 'B' },
        ],
        removeBlocks: ['fundamentos', 'instalacao', 'commits', 'mensagens', 'merge'],
      },
      { removeBlocks: ['merge'] },
      {
        blocks: [
          { key: 'fundamentos', title: 'Fundamentos' },
          { key: 'branches', title: 'Branches', topics: [{ key: 'merge', title: 'Merge' }] },
        ],
        removeBlocks: ['instalacao', 'commits', 'mensagens', 'merge'],
      },
    ]
    for (const input of cases) {
      const failure = await failureOf(update(fs, { revision, ...input }))
      expect(failure, JSON.stringify(input)).toBeInstanceOf(ToolInputError)
    }
    expect(await everything(fs)).toEqual(all)
  })

  it('runs the checks of create_roadmap: text that would read as structure, an invalid category', async () => {
    const fs = await seeded()
    const { revision } = await read(fs)
    const all = await everything(fs)
    for (const input of [
      {
        blocks: [
          { key: 'fundamentos', title: 'F', text: '- um item' },
          { key: 'branches', title: 'B' },
        ],
        removeBlocks: ['instalacao', 'commits', 'mensagens', 'merge'],
      },
      { category: 'A/B' },
      {
        blocks: [
          { key: 'fundamentos', title: 'F', references: [{ title: 'Não existe' }] },
          { key: 'branches', title: 'B' },
        ],
        removeBlocks: ['instalacao', 'commits', 'mensagens', 'merge'],
      },
    ]) {
      const failure = await failureOf(update(fs, { revision, ...input }))
      expect(failure, JSON.stringify(input)).toBeInstanceOf(ToolInputError)
    }
    expect(await everything(fs)).toEqual(all)
  })

  it('removes a category with null and writes nothing when nothing changes', async () => {
    const fs = await seeded()
    const first = await read(fs)
    await update(fs, { revision: first.revision, category: null })
    expect(roadmapCategoryOf((await fs.readText(PATH)).text)).toBeNull()
    const second = await read(fs)
    const all = await everything(fs)
    const same = await update(fs, { revision: second.revision, title: 'Git do zero' })
    expect(same.text).toContain('Nada mudou')
    expect(await everything(fs)).toEqual(all)
  })

  it('refuses an old track, which the app reads as a list of items (edit it in the app)', async () => {
    const fs = await seeded()
    await fs.write(
      'tracks/Antiga.md',
      '---\ntype: track\nid: 01JF0000000000000000000000\ntitle: "Antiga"\n---\n- [[Heap binário]]\n',
    )
    const shown = await withVault(sourceOf(fs), (vault) =>
      getRoadmap(vault, { roadmap: 'tracks/Antiga.md' }),
    )
    const revision = /Revisão: ([0-9a-f]{32})/u.exec(shown.text)?.[1] ?? ''
    const failure = await failureOf(
      withVault(sourceOf(fs), (vault) =>
        updateRoadmap(
          vault,
          updateRoadmapInput.parse({ roadmap: 'tracks/Antiga.md', revision, title: 'Nova' }),
          NOW,
        ),
      ),
    )
    expect(failure).toBeInstanceOf(ToolInputError)
    expect(splitFrontmatter((await fs.readText('tracks/Antiga.md')).text).body).toBe(
      '- [[Heap binário]]\n',
    )
  })

  it.each([
    ['an unknown key', { extra: true }],
    ['a revision that is not one', { revision: 'zz' }],
    ['a title with a bidi override', { title: 'a‮b' }],
    ['a key too long', { removeBlocks: ['a'.repeat(65)] }],
  ])('the schema refuses %s', (_case, change) => {
    expect(
      updateRoadmapInput.safeParse({ roadmap: PATH, revision: '0'.repeat(32), ...change }).success,
    ).toBe(false)
  })
})
