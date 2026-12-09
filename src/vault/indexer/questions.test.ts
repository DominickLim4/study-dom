import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { newActivityEvent } from '@/vault/log/events'
import { appendEvent } from '@/vault/log/log'
import { fullSnapshot } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexEvent, VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'pc-a1'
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

let clock = Date.UTC(2026, 11, 9, 10, 0)
const next = () => new Date((clock += 60_000))

const quiz = (id: string, options = '[a, b]') =>
  `\`\`\`quiz\nid: ${id}\nquestion: Pergunta ${id}\noptions: ${options}\nanswer: 0\n\`\`\`\n`

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(
    'questions/Redes/TCP.md',
    `# Handshake do TCP\n\n${quiz('q-1')}\n${quiz('q-2', '[Certo, Errado]')}\n${quiz('q-3')}\n\`\`\`quiz\nid: q-4\nquestion: quebrada\n\`\`\`\n`,
  )
  await fs.write('questions/Vazio.md', '')
  await fs.write('notes/fora.md', quiz('q-9'))
  await fs.write(
    'courses/Heap/course.md',
    '---\ntype: course\nid: C1\ntitle: Heaps\n---\n## Fundamentos\n\n- [[01-intro|Introdução]]\n- [[02-sem|Sem questões]]\n\n## Prática\n\n- [[03-fila|Fila]]\n',
  )
  const lesson = (id: string, title: string, body: string) =>
    `---\ntype: lesson\nid: ${id}\ncourse: C1\ntitle: ${title}\n---\nTexto.\n\n${body}`
  await fs.write('courses/Heap/01-intro.md', lesson('L1', 'Introdução', quiz('q-10')))
  await fs.write('courses/Heap/02-sem.md', lesson('L2', 'Sem questões', ''))
  await fs.write(
    'courses/Heap/03-fila.md',
    lesson('L3', 'Fila', `${quiz('q-11')}\n\`\`\`card\nid: c-1\nfront: a\nback: b\n\`\`\`\n`),
  )
  return fs
}

describe('questions', () => {
  it('lists each topic of the bank and each lesson with quizzes, with its questions and counts', async () => {
    const fs = await sample()
    const index = await start(fs)
    const bank = await index.questions()
    expect(
      bank.topics.map((topic) => [topic.source, topic.path, topic.title, topic.groups]),
    ).toEqual([
      ['own', 'questions/Redes/TCP.md', 'Handshake do TCP', ['Redes']],
      ['own', 'questions/Vazio.md', 'Vazio', []],
      ['course', 'courses/Heap/01-intro.md', 'Introdução', ['Heaps', 'Fundamentos']],
      ['course', 'courses/Heap/03-fila.md', 'Fila', ['Heaps', 'Prática']],
    ])
    const [tcp, empty, intro] = bank.topics
    expect(tcp).toMatchObject({
      total: 3,
      answered: 0,
      right: 0,
      wrong: 0,
      broken: [{ line: 23, message: expect.stringContaining('options') as string }],
    })
    expect(tcp?.questions).toEqual([
      { id: 'q-1', line: 2, state: 'new', attempts: 0 },
      { id: 'q-2', line: 9, state: 'new', attempts: 0 },
      { id: 'q-3', line: 16, state: 'new', attempts: 0 },
    ])
    expect(empty).toMatchObject({ total: 0, questions: [], broken: [] })
    expect(intro).toMatchObject({
      course: { dir: 'courses/Heap', title: 'Heaps', lesson: 'L1', target: '01-intro' },
      questions: [{ id: 'q-10', state: 'new', attempts: 0 }],
      total: 1,
    })
  })

  it('takes the last answer of each question as its state, from every source of the log', async () => {
    const fs = await sample()
    const index = await start(fs)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))
    const answer = async (activity: string, correct: boolean, where: object) => {
      const event = newActivityEvent({ activity, kind: 'quiz', correct, ...where }, DEVICE, next())
      await appendEvent(fs, DEVICE, event)
      return event.at
    }
    const topic = { topic: 'questions/Redes/TCP.md' }
    await answer('q-1', false, topic)
    const last = await answer('q-1', true, topic)
    await answer('q-2', false, topic)
    await answer('q-10', false, { lesson: 'L1' })
    await whenIdle(index)
    expect(new Set(events.flatMap((event) => event.changed))).toContain('questions/Redes/TCP.md')

    const [tcp, , intro] = (await index.questions()).topics
    expect(tcp?.questions).toEqual([
      { id: 'q-1', line: 2, state: 'right', attempts: 2, lastAt: last },
      { id: 'q-2', line: 9, state: 'wrong', attempts: 1, lastAt: expect.any(String) as string },
      { id: 'q-3', line: 16, state: 'new', attempts: 0 },
    ])
    expect(tcp).toMatchObject({ total: 3, answered: 2, right: 1, wrong: 1 })
    expect(tcp?.lastAt).toBe(tcp?.questions[1]?.lastAt)
    expect(intro).toMatchObject({ answered: 1, right: 0, wrong: 1 })
    expect(await fullSnapshot(index)).toEqual(await fullSnapshot(await start(fs)))
  })

  it('follows a topic that is added, edited or removed', async () => {
    const fs = await sample()
    const index = await start(fs)
    await fs.write('questions/Novo.md', `# Novo\n\n${quiz('q-20')}`)
    await fs.remove('questions/Vazio.md')
    await fs.write('questions/Redes/TCP.md', `# TCP\n\n${quiz('q-1')}`)
    await whenIdle(index)
    const own = (await index.questions()).topics.filter((topic) => topic.source === 'own')
    expect(own.map((topic) => [topic.title, topic.total])).toEqual([
      ['Novo', 1],
      ['TCP', 1],
    ])
  })
})
