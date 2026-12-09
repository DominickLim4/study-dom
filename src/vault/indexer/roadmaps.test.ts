import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  newAttemptEvent,
  newLessonDoneEvent,
  newRoadmapNodeEvent,
  newStudiedEvent,
  type LogEvent,
} from '@/vault/log/events'
import { appendEvent } from '@/vault/log/log'
import { buildProfileModel } from '@/vault/profile/model'
import { fullSnapshot } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import { MAX_ROADMAP_ISSUES, analyzeNote, parseRecord } from './record'
import type { VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'mac-a1'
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

let clock = Date.UTC(2026, 11, 3, 10, 0)
async function record(fs: VaultFS, make: (now: Date) => LogEvent) {
  clock += 60_000
  await appendEvent(fs, DEVICE, make(new Date(clock)))
}

const ROADMAP = [
  '---',
  'type: track',
  'id: R1',
  'title: "Python"',
  '---',
  'Do zero.',
  '',
  '## Fundamentos',
  '',
  '- [[Variáveis]]',
  '- [[Dois]]',
  '- Tipos',
  '  - [[Sem id]]',
  '  - Números ^num',
  '- Controle de fluxo',
  '',
  '## Funções',
  '',
  '- [[Variáveis]] — de novo',
  '',
  '```roadmap',
  'version 1',
  'node num side=left',
  'linha desconhecida',
  '```',
  '',
].join('\n')

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write('notes/Variáveis.md', '---\nid: N1\n---\nTexto.\n')
  await fs.write('notes/Sem id.md', 'Sem id.\n')
  await fs.write(
    'problems/Dois/problem.md',
    '---\ntype: problem\nid: P1\ntitle: Dois números\n---\n',
  )
  await fs.write('tracks/Python.md', ROADMAP)
  await fs.write(
    'tracks/Velha.md',
    '---\ntype: track\nid: T2\ntitle: Velha\n---\n- [[Dois]]\n- [[Variáveis|var]]\n',
  )
  return fs
}

describe('index: tracks read as roadmaps', () => {
  it("gives each block of a roadmap its mark only, and an old track's its items", async () => {
    const fs = await sample()
    const index = await start(fs)
    let [python] = await index.tracks()
    expect(python?.format).toBe('roadmap')
    expect(python?.issues).toEqual([
      {
        field: 'roadmap',
        // Lines of the body, as for the items of a track.
        message: 'line 19: a line this version does not know (unknown-line)',
      },
    ])
    expect(python?.items.map((item) => [item.target, item.node, item.status])).toEqual([
      ['Variáveis', 'fundamentos', 'open'],
      ['Dois', 'fundamentos', 'open'],
      ['Sem id', 'tipos', 'none'],
    ])
    expect(python?.repeated).toEqual([{ target: 'Variáveis', line: 13 }])
    expect(
      python?.nodes.map((node) => [node.key, node.title, node.kind, node.parent ?? null]),
    ).toEqual([
      ['fundamentos', 'Fundamentos', 'main', null],
      ['tipos', 'Tipos', 'topic', 'fundamentos'],
      ['num', 'Números', 'topic', 'tipos'],
      ['controle-de-fluxo', 'Controle de fluxo', 'topic', 'fundamentos'],
      ['funcoes', 'Funções', 'main', null],
    ])
    expect(python?.nodes.map((node) => [node.status, node.source, node.items])).toEqual([
      [null, 'none', [0, 1]],
      [null, 'none', [2]],
      [null, 'none', []],
      [null, 'none', []],
      // An item named again in another block is listed there too.
      [null, 'none', [0]],
    ])
    expect(python?.roadmap).toEqual({
      done: 0,
      doing: 0,
      skipped: 0,
      total: 5,
      next: 'fundamentos',
    })

    await record(fs, (now) => newStudiedEvent({ note: 'N1' }, DEVICE, now))
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'tipos', status: 'done' }, DEVICE, now),
    )
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'num', status: 'doing' }, DEVICE, now),
    )
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'controle-de-fluxo', status: 'skip' }, DEVICE, now),
    )
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'T2', node: 'dois', status: 'skip' }, DEVICE, now),
    )
    await whenIdle(index)
    ;[python] = await index.tracks()
    // The items done are counted, but only the marks decide.
    expect(python?.nodes.map((node) => [node.key, node.status, node.done, node.total])).toEqual([
      ['fundamentos', null, 1, 2],
      ['tipos', 'done', 0, 0],
      ['num', 'doing', 0, 0],
      ['controle-de-fluxo', 'skip', 0, 0],
      ['funcoes', null, 1, 1],
    ])
    expect(python?.roadmap).toEqual({
      done: 1,
      doing: 1,
      skipped: 1,
      total: 4,
      next: 'fundamentos',
    })

    await record(fs, (now) =>
      newAttemptEvent(
        { problem: 'P1', solution: 's.py', lang: 'py', passed: 1, total: 1, durationMs: 1 },
        DEVICE,
        now,
      ),
    )
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'num', status: null }, DEVICE, now),
    )
    await whenIdle(index)
    const [last, old] = await index.tracks()
    python = last
    expect(python?.roadmap).toEqual({
      done: 1,
      doing: 0,
      skipped: 1,
      total: 4,
      next: 'fundamentos',
    })
    expect(python?.items[1]).toMatchObject({ kind: 'problem', status: 'done' })

    // An old track: a spine of its items, titled by what they point to.
    expect(old?.format).toBe('track')
    expect(old?.nodes.map((node) => [node.key, node.title, node.status])).toEqual([
      ['dois', 'Dois números', 'skip'],
      ['var', 'Variáveis', 'done'],
    ])
    expect(old?.items.map((item) => item.node)).toEqual(['dois', 'var'])
    expect(await fullSnapshot(index)).toEqual(await fullSnapshot(await start(fs)))
  })

  it('dates a roadmap by its latest block mark, a cleared one included', async () => {
    const fs = await sample()
    const index = await start(fs)
    let [python, old] = await index.tracks()
    expect(python?.markedAt).toBeUndefined()
    expect(old?.markedAt).toBeUndefined()

    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'tipos', status: 'done' }, DEVICE, now),
    )
    const first = new Date(clock).toISOString()
    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'T2', node: 'dois', status: 'skip' }, DEVICE, now),
    )
    await whenIdle(index)
    ;[python, old] = await index.tracks()
    expect(python?.markedAt).toBe(first)
    expect(old?.markedAt).toBeDefined()

    await record(fs, (now) =>
      newRoadmapNodeEvent({ track: 'R1', node: 'tipos', status: null }, DEVICE, now),
    )
    const cleared = new Date(clock).toISOString()
    await whenIdle(index)
    ;[python, old] = await index.tracks()
    expect(python?.markedAt).toBe(cleared)
    expect(old?.markedAt).not.toBe(cleared)
  })

  it('reads a heading link as an item of its own: a course section with its state', async () => {
    const fs = createMemoryVaultFS()
    const lesson = (id: string) => `---\ntype: lesson\nid: ${id}\ncourse: C1\n---\nTexto.\n`
    await fs.write(
      'courses/Py/course.md',
      [
        '---',
        'type: course',
        'id: C1',
        'title: Python do zero',
        '---',
        '## Base',
        '- [[01-a]]',
        '- [[02-b]]',
        '## Funções',
        '- [[03-c]]',
        '- [[04-d]]',
        '## Vazio',
        '',
      ].join('\n'),
    )
    for (const [file, id] of [
      ['01-a', 'L1'],
      ['02-b', 'L2'],
      ['03-c', 'L3'],
      ['04-d', 'L4'],
    ] as const) {
      await fs.write(`courses/Py/${file}.md`, lesson(id))
    }
    await fs.write('notes/Laços.md', '---\nid: N1\n---\n## for\n')
    await fs.write('problems/Dois/problem.md', '---\ntype: problem\nid: P1\n---\n')
    await fs.write(
      'tracks/Mapa.md',
      [
        '---',
        'type: track',
        'id: R1',
        '---',
        '## Começo',
        '- [[Py]]',
        '- [[Py#Base]]',
        '- [[Py#funções]]',
        '- [[Py#Nenhuma]]',
        '- [[Py#Vazio]]',
        '- [[Laços#for]]',
        '- [[Laços]]',
        '- [[Dois]]',
        '## Depois',
        '- [[Py#Base]]',
        '- [[Py#Base]]',
        '```roadmap',
        'version 1',
        '```',
        '',
      ].join('\n'),
    )
    const index = await start(fs)
    await record(fs, (now) => newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, now))
    await record(fs, (now) => newLessonDoneEvent({ lesson: 'L2', course: 'C1' }, DEVICE, now))
    await record(fs, (now) => newLessonDoneEvent({ lesson: 'L3', course: 'C1' }, DEVICE, now))
    await record(fs, (now) =>
      newAttemptEvent(
        { problem: 'P1', solution: 's.py', lang: 'py', passed: 0, total: 1, durationMs: 1 },
        DEVICE,
        now,
      ),
    )
    await whenIdle(index)
    const [map] = await index.tracks()
    expect(
      map?.items.map((item) => [
        item.title,
        item.kind,
        item.heading ?? null,
        item.status,
        item.started ?? false,
        item.lessons ?? null,
      ]),
    ).toEqual([
      ['Python do zero', 'course', null, 'open', true, { done: 3, total: 4 }],
      ['Python do zero › Base', 'course', 'Base', 'done', false, { done: 2, total: 2 }],
      ['Python do zero › funções', 'course', 'funções', 'open', true, { done: 1, total: 2 }],
      ['Python do zero › Nenhuma', 'course', 'Nenhuma', 'none', false, null],
      ['Python do zero › Vazio', 'course', 'Vazio', 'open', false, { done: 0, total: 0 }],
      ['Laços › for', 'note', 'for', 'open', false, null],
      ['Laços', 'note', null, 'open', false, null],
      ['Dois', 'problem', null, 'open', true, null],
    ])
    expect(map?.items[3]?.issue).toBe('the course has no section "Nenhuma"')
    // A section named twice in a block is listed once; another block lists it too.
    expect(map?.nodes.map((node) => [node.key, node.items, node.status])).toEqual([
      ['comeco', [0, 1, 2, 3, 4, 5, 6, 7], null],
      ['depois', [1], null],
    ])
    expect(map?.repeated.map((item) => item.line)).toEqual([10, 11])
  })

  it('keeps what a track says through the cache, and caps its problems', () => {
    const stat = { size: 1, mtime: 1 }
    const analyzed = analyzeNote(ROADMAP, stat, { track: true })
    expect(parseRecord(JSON.parse(JSON.stringify(analyzed)))).toEqual(analyzed)
    const old = analyzeNote('- [[A#Seção|apelido]] nota\n', stat, { track: true })
    expect(old.track?.items).toEqual([
      { target: 'A', heading: 'Seção', alias: 'apelido', text: 'nota', line: 0, node: 'apelido' },
    ])
    expect(parseRecord(JSON.parse(JSON.stringify(old)))).toEqual(old)

    const noisy = analyzeNote(
      [
        '## A',
        '```roadmap',
        ...Array.from({ length: 80 }, (_, i) => `ruído ${String(i)}`),
        '```',
      ].join('\n'),
      stat,
      { track: true },
    )
    const issues = (noisy.track?.issues ?? []).filter((issue) => issue.field === 'roadmap')
    expect(issues).toHaveLength(MAX_ROADMAP_ISSUES)
    expect(issues.at(-1)?.message).toBe('31 more problems')
    const many = analyzeNote(
      Array.from({ length: 1001 }, (_, i) => `## B${String(i)}`).join('\n') + '\n```roadmap\n```\n',
      stat,
      { track: true },
    )
    expect(many.track?.issues.at(-1)?.message).toBe(
      'more than 1000 blocks: the rest is left out (too-many-nodes)',
    )
  })

  it('leaves block marks out of the profile', () => {
    const events = [
      newRoadmapNodeEvent({ track: 'R1', node: 'a', status: 'done' }, DEVICE, new Date(clock)),
    ]
    const model = buildProfileModel(events, {
      problems: [],
      courses: [],
      decks: [],
      posts: [],
    } as never)
    expect(model.items).toEqual([])
    expect(model.totals.points).toBe(0)
  })
})
