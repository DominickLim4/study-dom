import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { LOG_VERSION, checkEvent, type LogEvent } from '@/vault/log/events'
import { appendEvent, LOG_DIR } from '@/vault/log/log'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const NOW = '2026-12-10T12:00:00.000Z'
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

async function start(fs: VaultFS, cache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

function event(device: string, type: string, at: string, fields: object, id?: string): LogEvent {
  return checkEvent({ v: LOG_VERSION, id: id ?? ulid(Date.parse(at)), at, device, type, ...fields })
}

const lines = (events: readonly LogEvent[]) =>
  events.map((item) => `${JSON.stringify(item)}\n`).join('')

const card = (id: string, front: string) =>
  `\`\`\`card\nid: ${id}\nfront: "${front}"\nback: "x"\n\`\`\`\n`
const PACK_ID = ulid(Date.parse('2026-11-20T10:00:00Z'))

async function sample(): Promise<{ fs: VaultFS; shared: LogEvent }> {
  const fs = createMemoryVaultFS()
  await fs.write(
    'problems/Dois/problem.md',
    '---\ntype: problem\nid: P1\ntitle: Dois ponteiros\ndifficulty: hard\n---\n',
  )
  await fs.write(
    'courses/C/course.md',
    '---\ntype: course\nid: C1\ntitle: Curso C\n---\n- [[01]]\n- [[02]]\n',
  )
  for (const id of ['01', '02']) {
    await fs.write(
      `courses/C/${id}.md`,
      `---\ntype: lesson\nid: L${id}\ncourse: C1\ntitle: Aula ${id}\n---\nTexto.\n`,
    )
  }
  await fs.write(
    'flashcards/Python/deck.md',
    `---\ntype: deck\nid: ${PACK_ID}\ntitle: Python\n---\n${card('c-py', 'Lista vazia?')}`,
  )
  await fs.write('notas/Heap.md', `---\nid: N1\n---\n${card('c-nota', 'O que é um heap?')}`)
  await fs.write(
    'blog/Primeiro.md',
    '---\ntype: post\ntitle: Primeiro post\ndate: 2026-11-25\ndraft: false\n---\nOi.\n',
  )
  await fs.write('blog/Rascunho.md', '---\ntype: post\ntitle: Rascunho\ndate: 2026-11-26\n---\n')
  const shared = event('mac-a1', 'review', '2026-12-01T11:00:00.000Z', {
    item: 'c-py',
    kind: 'card',
    rating: 3,
  })
  const mac = [
    event('mac-a1', 'focus', '2026-12-01T10:00:00.000Z', {
      startedAt: '2026-12-01T09:35:00.000Z',
      durationMs: 25 * 60_000,
      subject: { kind: 'note', id: 'N1' },
    }),
    shared,
    event('mac-a1', 'attempt', '2026-12-02T10:00:00.000Z', {
      problem: 'P1',
      solution: 's.py',
      lang: 'py',
      passed: 3,
      total: 3,
      durationMs: 9,
    }),
    event('mac-a1', 'lesson-done', '2026-12-02T11:00:00.000Z', { lesson: 'L01', course: 'C1' }),
  ]
  const win = [
    event('win-b2', 'lesson-done', '2026-12-03T11:00:00.000Z', { lesson: 'L02', course: 'C1' }),
    event('win-b2', 'review', '2026-12-03T12:00:00.000Z', {
      item: 'c-nota',
      kind: 'card',
      rating: 1,
    }),
  ]
  await fs.write(`${LOG_DIR}/mac-a1/2026-12.jsonl`, lines(mac))
  // A sync conflict copy repeats the same events: they count once.
  await fs.write(`${LOG_DIR}/mac-a1/2026-12 (1).jsonl`, lines(mac))
  await fs.write(`${LOG_DIR}/win-b2/2026-12.jsonl`, lines(win))
  return { fs, shared }
}

describe('profile in the index', () => {
  it('adds up the log and the index facts, each event once', async () => {
    const { fs } = await sample()
    const index = await start(fs)
    const profile = await index.profile(NOW, 'UTC')
    expect(profile.totals).toMatchObject({
      focusSessions: 1,
      focusMinutes: 25,
      reviews: 2,
      packReviews: 1,
      attempts: 1,
      problemsSolved: 1,
      solvedByDifficulty: { hard: 1 },
      lessonsDone: 2,
      coursesDone: 1,
      postsPublished: 1,
      packsCreated: 1,
      packs: 1,
    })
    // focus 25 + reviews 2·2 + attempt 3 + hard solve 40 + lessons 2·15 + course 100 + post 25.
    expect(profile.totals.points).toBe(25 + 4 + 3 + 40 + 30 + 100 + 25)
    expect(profile.level.level).toBe(2)
    expect(profile.badges.find((badge) => badge.id === 'cursos')?.unlockedAt).toBe(
      '2026-12-03T11:00:00.000Z',
    )
    expect(profile.grid.end).toBe('2026-12-10')
  })

  it('names in the history what each event refers to, from the index', async () => {
    const { fs } = await sample()
    const index = await start(fs)
    const page = await index.profileHistory(null, 20, 'UTC')
    const entries = page.days.flatMap((day) => day.entries)
    expect(entries.map((entry) => [entry.label, entry.item?.title, entry.points])).toEqual([
      ['Revisão de cartão', 'O que é um heap?', 2],
      ['Aula concluída e curso concluído', 'Aula 02', 115],
      ['Aula concluída', 'Aula 01', 15],
      ['Problema resolvido', 'Dois ponteiros', 43],
      ['Revisão de cartão', 'Lista vazia?', 2],
      ['Sessão de foco', 'Heap', 25],
      ['Post publicado', 'Primeiro post', 25],
      ['Pacote de flashcards criado', 'Python', 0],
    ])
  })

  it('names an answer to a question of the bank by its topic', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      'questions/Informática/Redes.md',
      '# Redes de computadores\n\n```quiz\nid: q-1\nquestion: O IP roteia?\noptions: [Certo, Errado]\nanswer: 0\n```\n',
    )
    await fs.write(
      `${LOG_DIR}/mac-a1/2026-12.jsonl`,
      lines([
        event('mac-a1', 'activity', '2026-12-04T10:00:00.000Z', {
          activity: 'q-1',
          topic: 'questions/Informática/Redes.md',
          kind: 'quiz',
          correct: true,
        }),
      ]),
    )
    const index = await start(fs)
    const page = await index.profileHistory(null, 20, 'UTC')
    const [entry] = page.days.flatMap((day) => day.entries)
    expect(entry?.label).toBe('Resposta de quiz')
    expect(entry?.item).toMatchObject({
      title: 'Redes de computadores',
      path: 'questions/Informática/Redes.md',
    })
  })

  it('gives the same profile and history after the cache is dropped and the vault read again', async () => {
    const { fs } = await sample()
    const cache = createMemoryIndexCache()
    const first = await start(fs, cache)
    const before = {
      profile: await first.profile(NOW, 'America/Sao_Paulo'),
      history: await first.profileHistory(null, 200, 'America/Sao_Paulo'),
    }
    await first.rebuild()
    expect(await first.profile(NOW, 'America/Sao_Paulo')).toEqual(before.profile)
    first.dispose()
    // From the saved cache, and from nothing.
    for (const again of [await start(fs, cache), await start(fs)]) {
      expect(await again.profile(NOW, 'America/Sao_Paulo')).toEqual(before.profile)
      expect(await again.profileHistory(null, 200, 'America/Sao_Paulo')).toEqual(before.history)
    }
  })

  it('follows new events, and an event already in the log adds nothing', async () => {
    const { fs, shared } = await sample()
    const index = await start(fs)
    const before = await index.profile(NOW, 'UTC')
    // The same event appended by another device folder.
    await fs.write(`${LOG_DIR}/linux-c3/2026-12.jsonl`, lines([{ ...shared, device: 'linux-c3' }]))
    await whenIdle(index)
    expect((await index.profile(NOW, 'UTC')).totals).toEqual(before.totals)
    await appendEvent(
      fs,
      'mac-a1',
      event('mac-a1', 'studied', '2026-12-04T10:00:00.000Z', { note: 'N1' }),
    )
    await whenIdle(index)
    const after = await index.profile(NOW, 'UTC')
    expect(after.totals.notesStudied).toBe(1)
    expect(after.totals.points).toBe(before.totals.points + 5)
  })

  it('refuses a time that is not one', async () => {
    const index = await start(createMemoryVaultFS())
    await expect(index.profile('ontem', 'UTC')).rejects.toThrow(RangeError)
  })
})

describe('profile of a large log', () => {
  /** About 50,000 events over five years, in month files of two devices. */
  async function largeLog(): Promise<{ fs: VaultFS; count: number }> {
    const fs = createMemoryVaultFS()
    const files = new Map<string, LogEvent[]>()
    let seed = 11
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    let count = 0
    const start = Date.parse('2021-12-01T00:00:00Z')
    for (let day = 0; day < 5 * 365; day++) {
      const perDay = Math.floor(random() * 55)
      for (let n = 0; n < perDay; n++) {
        const at = new Date(start + day * 86_400_000 + Math.floor(random() * 86_400_000))
        const device = random() < 0.5 ? 'mac-a1' : 'win-b2'
        const kind = random()
        const iso = at.toISOString()
        const item =
          kind < 0.6
            ? event(device, 'review', iso, {
                item: `c-${String(Math.floor(random() * 3000))}`,
                kind: 'card',
                rating: 3,
              })
            : kind < 0.75
              ? event(device, 'attempt', iso, {
                  problem: `p-${String(Math.floor(random() * 400))}`,
                  solution: 's.py',
                  lang: 'py',
                  passed: random() < 0.5 ? 2 : 1,
                  total: 2,
                  durationMs: 1,
                })
              : kind < 0.85
                ? event(device, 'activity', iso, {
                    activity: `a-${String(Math.floor(random() * 2000))}`,
                    kind: 'quiz',
                    correct: random() < 0.7,
                  })
                : kind < 0.95
                  ? event(device, 'focus', iso, {
                      startedAt: new Date(at.getTime() - 25 * 60_000).toISOString(),
                      durationMs: 25 * 60_000,
                    })
                  : event(device, 'studied', iso, {
                      note: `n-${String(Math.floor(random() * 500))}`,
                    })
        const path = `${LOG_DIR}/${device}/${iso.slice(0, 7)}.jsonl`
        const list = files.get(path) ?? []
        list.push(item)
        files.set(path, list)
        count++
      }
    }
    for (const [path, events] of files) await fs.write(path, lines(events))
    return { fs, count }
  }

  it('computes five years of events quickly, and answers again from what it kept', async () => {
    const { fs, count } = await largeLog()
    expect(count).toBeGreaterThan(45_000)
    const index = await start(fs)
    let started = performance.now()
    const first = await index.profile(NOW, 'America/Sao_Paulo')
    const firstMs = performance.now() - started
    started = performance.now()
    const second = await index.profile(NOW, 'America/Sao_Paulo')
    const secondMs = performance.now() - started
    started = performance.now()
    const page = await index.profileHistory(null, 50, 'America/Sao_Paulo')
    const historyMs = performance.now() - started
    started = performance.now()
    let cursor = page.next
    for (let pages = 0; pages < 20 && cursor !== null; pages++) {
      cursor = (await index.profileHistory(cursor, 50, 'America/Sao_Paulo')).next
    }
    const pagesMs = (performance.now() - started) / 20
    console.log(
      'PROFILE TIMING',
      JSON.stringify({
        events: count,
        firstMs: Math.round(firstMs),
        cachedMs: Math.round(secondMs),
        historyFirstPageMs: Math.round(historyMs),
        historyPageMs: Math.round(pagesMs * 10) / 10,
      }),
    )
    expect(second).toEqual(first)
    expect(first.totals.reviews + first.totals.attempts).toBeGreaterThan(30_000)
    expect(page.total).toBe(count)
    // Generous bounds: a slow CI machine must still pass.
    expect(firstMs).toBeLessThan(5000)
    expect(secondMs).toBeLessThan(1000)
  }, 60_000)
})
