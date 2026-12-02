import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { newAttemptEvent, newReviewEvent, type ReviewRating } from '@/vault/log/events'
import { LOG_DIR, appendEvent } from '@/vault/log/log'
import { countReads, readOnly } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexCache, IndexEvent, VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'mac-a1'
const NOW = '2026-12-01T20:00:00.000Z'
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

async function start(fs: VaultFS, cache: IndexCache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

const card = (id: string, front = 'Frente', back = 'Verso') =>
  `\`\`\`card\nid: ${id}\nfront: ${front}\nback: ${back}\n\`\`\`\n`

let clock = Date.UTC(2026, 11, 1, 9, 0)
async function rate(
  fs: VaultFS,
  item: string,
  rating: ReviewRating,
  kind: 'card' | 'problem' = 'card',
) {
  clock += 60_000
  await appendEvent(fs, DEVICE, newReviewEvent({ item, kind, rating }, DEVICE, new Date(clock)))
}

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(
    'notes/Heap.md',
    `# Heap\n\n${card('c-1', 'O que é um heap?')}\nTexto.\n\n${card('c-2')}`,
  )
  await fs.write('notes/Cópia.md', `Copiado:\n\n${card('c-1', 'Outra redação')}`)
  await fs.write(
    'notes/Quebrado.md',
    `${card('c-3').replace('back: Verso\n', '')}\n${card('c-4')}${card('c-4')}`,
  )
  await fs.write('notes/Sem cartões.md', 'Um texto sobre cartas e cardápios.\n')
  await fs.write(
    'courses/A/01.md',
    `---\ntype: lesson\nid: L1\ncourse: C\ntitle: A\n---\n${card('c-5')}\n\`\`\`quiz\nid: q-1\nquestion: q\noptions: [a, b]\nanswer: 0\n\`\`\`\n`,
  )
  await fs.write('problems/Soma/problem.md', '---\ntype: problem\nid: P1\ntitle: Soma\n---\n')
  return fs
}

describe('index: review queue', () => {
  it('finds the cards of every note, one card per id, and reports broken blocks', async () => {
    const fs = await sample()
    const index = await start(fs)
    const queue = await index.reviewQueue(NOW, 'UTC')
    expect(queue.fresh.map((item) => item.id)).toEqual(['c-5', 'c-1', 'c-2', 'c-4'])
    expect(queue.fresh[1]?.card).toEqual({
      front: 'Outra redação',
      back: 'Verso',
      sources: [
        { path: 'notes/Cópia.md', title: 'Cópia', line: 2, front: 'Outra redação', back: 'Verso' },
        { path: 'notes/Heap.md', title: 'Heap', line: 2, front: 'O que é um heap?', back: 'Verso' },
      ],
    })
    expect(queue.duplicates).toEqual([
      {
        id: 'c-1',
        sources: [
          { path: 'notes/Cópia.md', title: 'Cópia', line: 2 },
          { path: 'notes/Heap.md', title: 'Heap', line: 2 },
        ],
      },
    ])
    expect(queue.broken.map((entry) => [entry.path, entry.line, entry.message])).toEqual([
      ['notes/Quebrado.md', 0, 'back: back is required'],
      ['notes/Quebrado.md', 10, 'id: the id "c-4" is used by an earlier activity'],
    ])
    expect(queue.due).toEqual([])
    expect(queue.counts).toEqual({ due: 0, fresh: 4, unseen: 4, startedToday: 0, doneToday: 0 })
  })

  it('schedules from the log, and keeps a card history through edits, moves and deletion (R2)', async () => {
    const fs = await sample()
    const index = await start(fs)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))
    await rate(fs, 'c-2', 1)
    await rate(fs, 'c-2', 3)
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('notes/Heap.md')
    const memory = async () => {
      const queue = await index.reviewQueue(NOW, 'UTC')
      return [...queue.due, ...queue.fresh].find((item) => item.id === 'c-2')?.memory ?? null
    }
    const reviewed = await memory()
    expect(reviewed).toMatchObject({ reps: 2 })

    // Edited: the same id keeps its history.
    await fs.write(
      'notes/Heap.md',
      `# Heap\n\n${card('c-1', 'O que é um heap?')}\n${card('c-2', 'Nova frente')}`,
    )
    await whenIdle(index)
    expect(await memory()).toEqual(reviewed)
    // Moved to another note: still the same card.
    await fs.write('notes/Heap.md', `# Heap\n\n${card('c-1', 'O que é um heap?')}`)
    await fs.write('notes/Outra.md', card('c-2', 'Nova frente'))
    await whenIdle(index)
    expect(await memory()).toEqual(reviewed)
    // Deleted: gone from the queue, its events skipped and reported, still in the log.
    await fs.remove('notes/Outra.md')
    await whenIdle(index)
    expect(await memory()).toBeNull()
    const gone = await index.reviewQueue(NOW, 'UTC')
    expect([...gone.due, ...gone.fresh].some((item) => item.id === 'c-2')).toBe(false)
    expect(gone.skipped.map((skip) => [skip.key, skip.reason])).toEqual([
      ['card:c-2', 'unknown'],
      ['card:c-2', 'unknown'],
    ])
    expect(gone.counts.startedToday).toBe(1)
    // Back: with its history.
    await fs.write('notes/Volta.md', card('c-2'))
    await whenIdle(index)
    expect(await memory()).toEqual(reviewed)
  })

  it('puts problems in the schedule from their first solved attempt', async () => {
    const fs = await sample()
    const index = await start(fs)
    const attempt = (passed: number) => {
      clock += 60_000
      return newAttemptEvent(
        { problem: 'P1', solution: 's.py', lang: 'py', passed, total: 2, durationMs: 1 },
        DEVICE,
        new Date(clock),
      )
    }
    await appendEvent(fs, DEVICE, attempt(0))
    await whenIdle(index)
    expect((await index.reviewQueue(NOW, 'UTC')).due).toEqual([])
    await appendEvent(fs, DEVICE, attempt(2))
    await rate(fs, 'P1', 1, 'problem')
    await whenIdle(index)
    const queue = await index.reviewQueue(NOW, 'UTC')
    expect(queue.due.map((item) => [item.key, item.problem?.path])).toEqual([
      ['problem:P1', 'problems/Soma/problem.md'],
    ])
    expect(queue.counts.doneToday).toBe(2)
  })

  it('gives the same queue after the cache is thrown away and rebuilt from the vault (restriction 34)', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    const index = await start(fs, cache)
    const ratings: [string, ReviewRating][] = [
      ['c-1', 3],
      ['c-2', 1],
      ['c-5', 4],
      ['c-2', 3],
      ['c-1', 1],
      ['c-4', 2],
      ['c-1', 3],
    ]
    for (const [item, rating] of ratings) await rate(fs, item, rating)
    await fs.write(`${LOG_DIR}/win-b2/2026-12.jsonl`, 'linha ruim\n')
    await whenIdle(index)
    const times = [
      '2026-12-01T09:30:00.000Z',
      NOW,
      '2026-12-05T08:00:00.000Z',
      '2027-01-15T00:00:00.000Z',
    ]
    const zones = ['UTC', 'America/Sao_Paulo', 'Asia/Tokyo']
    const snapshot = async (handle: VaultIndexHandle) => {
      const result = []
      for (const time of times)
        for (const zone of zones) result.push(await handle.reviewQueue(time, zone))
      return result
    }
    const expected = await snapshot(index)
    expect(expected[1]?.counts.doneToday).toBe(7)
    index.dispose()

    await cache.clear(VAULT_ID)
    const rebuilt = await start(fs, cache)
    expect(await snapshot(rebuilt)).toEqual(expected)
    rebuilt.dispose()

    const counted = countReads(fs)
    const warm = await start(counted.fs, cache)
    expect(counted.reads).toEqual([])
    expect(await snapshot(warm)).toEqual(expected)
    await warm.rebuild()
    expect(await snapshot(warm)).toEqual(expected)
  })

  it('answers with the local zone, refuses a bad time, and never writes', async () => {
    const fs = await sample()
    const guarded = readOnly(fs)
    const index = await start(guarded.fs)
    await rate(fs, 'c-1', 3)
    await whenIdle(index)
    expect((await index.reviewQueue(NOW)).today).toMatch(/^2026-12-0[12]$/u)
    await expect(index.reviewQueue('ontem')).rejects.toThrow(RangeError)
    expect(guarded.attempts).toEqual([])
  })
})

describe('index: review settings of the vault', () => {
  it('takes new cards a day and the desired retention from .studydom/settings.json', async () => {
    const fs = await sample()
    const index = await start(fs)
    const before = await index.reviewQueue(NOW, 'UTC')
    expect(before.fresh).toHaveLength(4)

    await fs.write(
      '.studydom/settings.json',
      JSON.stringify({ review: { newPerDay: 1, desiredRetention: 0.97 } }),
    )
    const after = await index.reviewQueue(NOW, 'UTC')

    expect(after.fresh.map((item) => item.id)).toEqual(['c-5'])
    // A higher retention asks for the card again sooner.
    const good = (queue: typeof before) =>
      queue.fresh[0]?.preview.find((preview) => preview.rating === 4)?.interval ?? 0
    expect(good(after)).toBeLessThan(good(before))
  })

  it('uses the defaults for a file that is invalid', async () => {
    const fs = await sample()
    await fs.write('.studydom/settings.json', '{ "review": { "newPerDay": 9999 } ')
    const index = await start(fs)
    expect((await index.reviewQueue(NOW, 'UTC')).fresh).toHaveLength(4)
  })
})
