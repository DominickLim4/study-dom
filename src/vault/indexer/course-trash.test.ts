import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { newLessonDoneEvent, newMarkEvent, newReviewEvent } from '@/vault/log/events'
import { appendEvent } from '@/vault/log/log'
import { listTrash, moveToTrash, restoreFromTrash } from '@/vault/trash'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { VaultIndexHandle } from './types'

// A course moved to the trash and restored, as the index sees it: everything built from the
// course's files goes with them (the courses list and "Continuar", the review queue, search,
// roadmap items, links), the event log is never touched, and a restore gives back progress, the
// cards' schedule and the marks.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'mac-a1'
const NOW = '2026-12-20T12:00:00.000Z'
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

let clock = Date.UTC(2026, 11, 1, 10, 0)
const next = () => new Date((clock += 60_000))

const card = (id: string) => `\n\`\`\`card\nid: ${id}\nfront: Frente ${id}\nback: Verso\n\`\`\`\n`

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(
    'courses/Grafos/course.md',
    '---\ntype: course\nid: C1\ntitle: Grafos\n---\nUm curso.\n\n- [[01-vertices]]\n- [[02-arvores]]\n',
  )
  await fs.write(
    'courses/Grafos/01-vertices.md',
    `---\ntype: lesson\nid: L1\ncourse: C1\ntitle: Vértices\n---\nUm grafo tem vértices bipartidos.\n${card('c-1')}`,
  )
  await fs.write(
    'courses/Grafos/02-arvores.md',
    `---\ntype: lesson\nid: L2\ncourse: C1\ntitle: Árvores\n---\nUma árvore.\n${card('c-2')}`,
  )
  await fs.write('courses/Grafos/assets/figura.png', Uint8Array.of(0x89, 0x50))
  await fs.write('notes/Resumo.md', 'Ver [[01-vertices]].\n')
  await fs.write(
    'tracks/Trilha.md',
    '---\ntype: track\nid: T1\ntitle: Trilha\n---\n- [[01-vertices]]\n- [[Resumo]]\n',
  )
  await appendEvent(fs, DEVICE, newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next()))
  await appendEvent(
    fs,
    DEVICE,
    newReviewEvent({ item: 'c-1', kind: 'card', rating: 1 }, DEVICE, next()),
  )
  const anchor = { exact: 'bipartidos', prefix: 'vértices ', suffix: '.', start: 0 }
  await appendEvent(
    fs,
    DEVICE,
    newMarkEvent({ lesson: 'L1', course: 'C1', anchor, color: 'green' }, DEVICE, next()),
  )
  return fs
}

async function start(fs: VaultFS) {
  const index = createIndex(fs, VAULT_ID, createMemoryIndexCache(), fast)
  open.push(index)
  await whenIdle(index)
  return index
}

/** What the screens build from the index, for the course and its lessons. */
async function seen(index: VaultIndexHandle) {
  const courses = await index.courses()
  const queue = await index.reviewQueue(NOW, 'UTC')
  const [track] = await index.tracks()
  const health = await index.health()
  const items = [...queue.due, ...queue.fresh]
  return {
    courses: courses.map((course) => [course.title, course.done, course.total]),
    due: queue.due.map((item) => item.id),
    cards: items.map((item) => item.id).sort(),
    search: (await index.search('bipartidos')).map((hit) => hit.path),
    catalog: (await index.catalog())
      .map((entry) => entry.path)
      .filter((path) => path.startsWith('courses/'))
      .sort(),
    trackItem: track?.items.find((item) => item.target === '01-vertices')?.kind,
    brokenLinks: health.groups
      .filter((group) => group.kind === 'broken-link' || group.kind === 'track-item')
      .flatMap((group) =>
        group.findings.map((finding) =>
          'path' in finding ? `${finding.kind} ${finding.path}` : finding.kind,
        ),
      ),
    marks: (await index.marks('L1')).length,
  }
}

const log = async (fs: VaultFS) => {
  const entries = await fs.list('.studydom/log', { recursive: true })
  const files = entries.filter((entry) => entry.kind === 'file')
  return Promise.all(files.map(async (entry) => (await fs.readText(entry.path)).text))
}

describe('a course moved to the trash and restored', () => {
  it('leaves every list, queue and search, keeps the log, and comes back with its history', async () => {
    const fs = await sample()
    const index = await start(fs)
    const before = await seen(index)
    expect(before).toEqual({
      courses: [['Grafos', 1, 2]],
      due: ['c-1'],
      cards: ['c-1', 'c-2'],
      search: ['courses/Grafos/01-vertices.md'],
      catalog: [
        'courses/Grafos/01-vertices.md',
        'courses/Grafos/02-arvores.md',
        'courses/Grafos/course.md',
      ],
      trackItem: 'lesson',
      brokenLinks: [],
      marks: 1,
    })
    const history = await log(fs)

    const item = await moveToTrash(fs, 'courses/Grafos', next())
    await whenIdle(index)

    expect(await seen(index)).toEqual({
      courses: [],
      due: [],
      cards: [],
      search: [],
      catalog: [],
      // The roadmap's block and the note's link show what is missing; nothing breaks.
      trackItem: 'unresolved',
      brokenLinks: ['broken-link notes/Resumo.md', 'track-item tracks/Trilha.md'],
      // The marks stay in the log, with the lesson's id.
      marks: 1,
    })
    expect(await log(fs)).toEqual(history)
    expect((await listTrash(fs)).map((trashed) => trashed.originalPath)).toEqual(['courses/Grafos'])

    expect(await restoreFromTrash(fs, item.id)).toBe('courses/Grafos')
    await whenIdle(index)

    expect(await seen(index)).toEqual(before)
    expect(await log(fs)).toEqual(history)
  })

  it('moves the folder as it is now, also what the index has not read yet', async () => {
    const fs = await sample()
    const index = await start(fs)
    await fs.write(
      'courses/Grafos/03-novo.md',
      '---\ntype: lesson\nid: L3\ncourse: C1\n---\nNovo.\n',
    )

    const item = await moveToTrash(fs, 'courses/Grafos', next())
    await whenIdle(index)

    expect(await fs.list('courses', { recursive: true }).catch(() => [])).toEqual([])
    expect(await restoreFromTrash(fs, item.id)).toBe('courses/Grafos')
    expect(await fs.stat('courses/Grafos/03-novo.md')).not.toBeNull()
  })
})
