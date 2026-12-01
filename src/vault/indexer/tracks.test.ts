import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { summarizeStudy } from '@/vault/activity-summary'
import {
  newAttemptEvent,
  newLessonDoneEvent,
  newStudiedEvent,
  type LogEvent,
} from '@/vault/log/events'
import { appendEvent, readEvents } from '@/vault/log/log'
import { fullSnapshot, readOnly } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexEvent, VaultIndexHandle } from './types'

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

let clock = Date.UTC(2026, 11, 1, 10, 0)
async function record(fs: VaultFS, make: (now: Date) => LogEvent) {
  clock += 60_000
  await appendEvent(fs, DEVICE, make(new Date(clock)))
}

const lesson = (id: string) =>
  `---\ntype: lesson\nid: ${id}\ncourse: C1\ntitle: Aula ${id}\n---\nTexto.\n`

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write('notes/Grafos.md', '---\nid: N1\n---\nGrafos.\n')
  await fs.write('notes/Sem id.md', 'Sem id.\n')
  await fs.write(
    'courses/C/course.md',
    '---\ntype: course\nid: C1\ntitle: Curso C\n---\n- [[01]]\n- [[02]]\n',
  )
  await fs.write('courses/C/01.md', lesson('L1'))
  await fs.write(
    'courses/Vazio/course.md',
    '---\ntype: course\nid: C2\ntitle: Vazio\n---\nSem aulas.\n',
  )
  await fs.write('problems/Dois/problem.md', '---\ntype: problem\nid: P1\ntitle: Dois\n---\n')
  await fs.write('drawings/x.excalidraw', '{}')
  await fs.write(
    'tracks/Trilha.md',
    [
      '---',
      'type: track',
      'id: T1',
      'title: Minha trilha',
      '---',
      '- [[Grafos]] primeiro',
      '  - [[Sem id]]',
      '- [[01]]',
      '- [[C]]',
      '- [[Dois]]',
      '- [[Vazio]]',
      '- [[x.excalidraw]]',
      '- [[Falta]]',
      '- [[Grafos|de novo]]',
      '- [[falta]]',
      '',
    ].join('\n'),
  )
  await fs.write('tracks/Sem tipo.md', '- [[Grafos]]\n')
  return fs
}

describe('index: tracks (F2)', () => {
  it('resolves each item once, with its kind and state, and counts only items with a state', async () => {
    const fs = await sample()
    const index = await start(fs)
    const [loose, track] = await index.tracks()
    expect(loose).toMatchObject({
      path: 'tracks/Sem tipo.md',
      title: 'Sem tipo',
      issues: [{ field: 'type' }],
    })
    expect(track?.title).toBe('Minha trilha')
    expect(track?.id).toBe('T1')
    expect(
      track?.items.map((item) => [
        item.target,
        item.kind,
        item.path,
        item.title,
        item.status,
        item.issue,
      ]),
    ).toEqual([
      ['Grafos', 'note', 'notes/Grafos.md', 'Grafos', 'open', undefined],
      [
        'Sem id',
        'note',
        'notes/Sem id.md',
        'Sem id',
        'none',
        'the note has no id, so it cannot be marked as studied',
      ],
      ['01', 'lesson', 'courses/C/01.md', 'Aula L1', 'open', undefined],
      ['C', 'course', 'courses/C/course.md', 'Curso C', 'open', undefined],
      ['Dois', 'problem', 'problems/Dois/problem.md', 'Dois', 'open', undefined],
      ['Vazio', 'course', 'courses/Vazio/course.md', 'Vazio', 'open', undefined],
      ['x.excalidraw', 'drawing', 'drawings/x.excalidraw', 'x.excalidraw', 'none', undefined],
      ['Falta', 'unresolved', null, 'Falta', 'none', undefined],
    ])
    expect(track?.items[0]?.text).toBe('primeiro')
    expect(track?.repeated).toEqual([
      { target: 'Grafos', line: 8 },
      { target: 'falta', line: 9 },
    ])
    expect(track).toMatchObject({ done: 0, total: 5, next: { target: 'Grafos', kind: 'note' } })
  })

  it('follows the log and the vault, and reports the track as changed', async () => {
    const fs = await sample()
    const index = await start(fs)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))
    await record(fs, (now) => newStudiedEvent({ note: 'N1' }, DEVICE, now))
    await record(fs, (now) => newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, now))
    await record(fs, (now) =>
      newAttemptEvent(
        { problem: 'P1', solution: 's.py', lang: 'py', passed: 2, total: 2, durationMs: 1 },
        DEVICE,
        now,
      ),
    )
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('tracks/Trilha.md')
    let track = (await index.tracks())[1]
    expect(track?.items.map((item) => item.status)).toEqual([
      'done',
      'none',
      'done',
      'open',
      'done',
      'open',
      'none',
      'none',
    ])
    // A course is done when every lesson of its outline is; the empty one never is.
    expect(track).toMatchObject({ done: 3, total: 5, next: { target: 'C', kind: 'course' } })

    events.length = 0
    await fs.write('courses/C/02.md', lesson('L2'))
    await record(fs, (now) => newLessonDoneEvent({ lesson: 'L2', course: 'C1' }, DEVICE, now))
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('tracks/Trilha.md')
    track = (await index.tracks())[1]
    expect(track).toMatchObject({ done: 4, total: 5, next: { target: 'Vazio' } })

    events.length = 0
    await fs.write('notes/Falta.md', '---\nid: N9\n---\n')
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('tracks/Trilha.md')
    track = (await index.tracks())[1]
    expect(track?.items.at(-1)).toMatchObject({
      kind: 'note',
      path: 'notes/Falta.md',
      status: 'open',
    })
    expect(track?.total).toBe(6)
    expect(await fullSnapshot(index)).toEqual(await fullSnapshot(await start(fs)))
  })

  it('answers the study activity from the log, with the review forecast', async () => {
    const fs = await sample()
    const guarded = readOnly(fs)
    const index = await start(guarded.fs)
    await record(fs, (now) => newStudiedEvent({ note: 'N1' }, DEVICE, now))
    await whenIdle(index)
    const now = '2026-12-02T12:00:00.000Z'
    const activity = await index.activity(now, 'America/Sao_Paulo')
    const { events } = await readEvents(fs)
    expect(activity).toEqual({
      ...summarizeStudy(events, new Date(now), { timeZone: 'America/Sao_Paulo' }),
      forecast: (await index.reviewQueue(now, 'America/Sao_Paulo')).forecast,
    })
    // Studied yesterday only: today, not over yet, keeps the streak.
    expect(activity.streak).toEqual({ current: 1, longest: 1 })
    expect((await index.activity(now)).today).toMatch(/^2026-12-0[23]$/u)
    expect(guarded.attempts).toEqual([])
  })
})
