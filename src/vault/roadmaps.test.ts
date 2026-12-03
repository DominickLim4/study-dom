import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError } from '@/platform/types'
import { readFrontmatter } from './indexer/frontmatter'
import { splitFrontmatter } from './notes'
import { RoadmapInputError, readRoadmap, type Roadmap } from './roadmap-format'
import { emptyRoadmap, openRoadmap, planRoadmap, roadmapFileText, saveRoadmap } from './roadmaps'
import { createPlannedTrack, plannedTrackPath } from './tracks'

const OLD = [
  '---',
  'type: track',
  'id: T1',
  'title: "Grafos"',
  '---',
  'Uma trilha.',
  '',
  '- [[Grafos|O que é]] — ler antes',
  '- [[BFS]]',
  '',
].join('\n')

const SAMPLE: Roadmap = {
  description: 'Do zero ao primeiro programa.',
  nodes: [
    {
      key: 'base',
      title: 'Base',
      kind: 'main',
      body: 'Onde tudo começa.',
      links: [{ target: 'Variáveis' }],
      resources: [{ title: 'Docs', url: 'https://docs.python.org/3/' }],
    },
    {
      key: 'tipos',
      title: 'Tipos',
      kind: 'topic',
      parent: 'base',
      body: '',
      links: [],
      resources: [],
    },
    { key: 'funcoes', title: 'Funções', kind: 'main', body: '', links: [], resources: [] },
  ],
  edges: [],
  extraLines: [],
}

describe('a roadmap in the vault', () => {
  it('opens an old track without writing, and writes it as a roadmap on the first edit', async () => {
    const fs = createMemoryVaultFS()
    const stat = await fs.write('tracks/Grafos.md', OLD)
    const opened = await openRoadmap(fs, 'tracks/Grafos.md', {
      titleOf: (link) => (link.target === 'Grafos' ? 'Grafos: o que é' : undefined),
    })
    expect(opened.reading.format).toBe('track')
    expect(opened.reading.roadmap.nodes.map((node) => node.title)).toEqual([
      'Grafos: o que é',
      'BFS',
    ])
    // Saving it unchanged writes nothing.
    const same = await saveRoadmap(fs, opened, opened.reading.roadmap)
    expect(same.status).toBe('saved')
    expect((await fs.stat('tracks/Grafos.md'))?.mtime).toBe(stat.mtime)
    expect((await fs.readText('tracks/Grafos.md')).text).toBe(OLD)

    const edited: Roadmap = {
      ...opened.reading.roadmap,
      nodes: [
        ...opened.reading.roadmap.nodes,
        {
          key: 'novo',
          title: 'Novo',
          kind: 'topic',
          parent: 'bfs',
          body: '',
          links: [],
          resources: [],
        },
      ],
    }
    const preview = roadmapFileText(opened, edited)
    const saved = await saveRoadmap(fs, opened, edited)
    expect(saved.status).toBe('saved')
    const text = (await fs.readText('tracks/Grafos.md')).text
    expect(text).toBe(preview)
    expect(text).toBe(
      [
        '---',
        'type: track',
        'id: T1',
        'title: "Grafos"',
        '---',
        'Uma trilha.',
        '',
        '## Grafos: o que é ^o-que-e',
        '',
        '- [[Grafos|O que é]] — ler antes',
        '',
        '## BFS',
        '',
        '- [[BFS]]',
        '- Novo',
        '',
        '```roadmap',
        'version 1',
        '```',
        '',
      ].join('\n'),
    )
    const again = readRoadmap(splitFrontmatter(text).body)
    expect(again.format).toBe('roadmap')
    expect(again.roadmap).toEqual(edited)
  })

  it('writes nothing over a file that changed since it was opened', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/Grafos.md', OLD)
    const opened = await openRoadmap(fs, 'tracks/Grafos.md')
    await fs.write('tracks/Grafos.md', `${OLD}- [[DFS]]\n`)
    const result = await saveRoadmap(fs, opened, { ...opened.reading.roadmap, description: 'x' })
    expect(result.status).toBe('conflict')
    expect((await fs.readText('tracks/Grafos.md')).text).toBe(`${OLD}- [[DFS]]\n`)
    await fs.remove('tracks/Grafos.md')
    expect((await saveRoadmap(fs, opened, emptyRoadmap())).status).toBe('missing')
  })

  it('refuses to save what it opened read-only, and a roadmap a file cannot hold', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('tracks/Novo.md', '## A\n```roadmap\nversion 9\n```\n')
    const newer = await openRoadmap(fs, 'tracks/Novo.md')
    expect(await saveRoadmap(fs, newer, emptyRoadmap())).toEqual({ status: 'read-only' })
    await fs.write('tracks/Ok.md', '## A\n')
    const ok = await openRoadmap(fs, 'tracks/Ok.md')
    const bad = {
      ...emptyRoadmap(),
      nodes: [{ ...SAMPLE.nodes[1], key: 'x' } as Roadmap['nodes'][number]],
    }
    await expect(saveRoadmap(fs, ok, bad)).rejects.toBeInstanceOf(RoadmapInputError)
  })

  it('plans a new roadmap whose preview is the file written', async () => {
    const fs = createMemoryVaultFS()
    const plan = planRoadmap({ title: 'Python: do zero', roadmap: SAMPLE }, new Date(0))
    expect(await plannedTrackPath(fs, plan)).toBe('tracks/Python do zero.md')
    const created = await createPlannedTrack(fs, plan)
    const text = (await fs.readText(created.path)).text
    expect(text).toBe(plan.text)
    const { frontmatterRaw, body } = splitFrontmatter(text)
    expect(readFrontmatter(frontmatterRaw)).toMatchObject({
      type: 'track',
      id: plan.id,
      title: 'Python: do zero',
    })
    expect(readRoadmap(body).roadmap).toEqual(SAMPLE)
    expect(() => planRoadmap({ title: '###', roadmap: SAMPLE })).toThrow(VaultFsError)
  })
})
