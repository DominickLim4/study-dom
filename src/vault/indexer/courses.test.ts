import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  newActivityEvent,
  newLessonDoneEvent,
  newMarkChangeEvent,
  newMarkEvent,
} from '@/vault/log/events'
import { appendEvent } from '@/vault/log/log'
import { countReads, fullSnapshot, readOnly } from '@/vault/testing/index-helpers'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { IndexCache, IndexEvent, StoredIndex, VaultIndexHandle } from './types'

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

async function start(fs: VaultFS, cache: IndexCache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

let clock = Date.UTC(2026, 11, 1, 10, 0)
const next = () => new Date((clock += 60_000))

const lesson = (id: string, title: string, course = 'C1', blocks = '') =>
  `---\ntype: lesson\nid: ${id}\ncourse: ${course}\ntitle: ${title}\n---\nTexto.\n${blocks}`
const card = (id: string) => `\n\`\`\`card\nid: ${id}\nfront: a\nback: b\n\`\`\`\n`
const quiz = (id: string) =>
  `\n\`\`\`quiz\nid: ${id}\nquestion: q\noptions: [a, b]\nanswer: 0\n\`\`\`\n`

async function sample(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(
    'courses/Heap/course.md',
    [
      '---',
      'type: course',
      'id: C1',
      'title: Heaps',
      'level: iniciante',
      'language: pt',
      'origin: { by: generated, at: "2026-12-01" }',
      '---',
      'Apresentação.',
      '',
      '## Base',
      '- [[01-intro|Introdução]]',
      '- [[02-heap|Heap binário]]',
      '## Prática',
      '- [[03-fila]]',
      '- [[geral]]',
      '- [[figura.png]]',
      '',
    ].join('\n'),
  )
  await fs.write(
    'courses/Heap/01-intro.md',
    lesson(
      'L1',
      'Intro',
      'C1',
      quiz('q-1') + card('c-1') + card('c-1') + '\n```quiz\nid: x\n```\n',
    ),
  )
  await fs.write('courses/Heap/03-fila.md', lesson('L3', 'Fila', 'OUTRO'))
  await fs.write('notes/geral.md', '---\nid: N1\n---\nUma nota comum.\n')
  await fs.write('notes/figura.png', Uint8Array.of(1, 2))
  // Another course with a lesson of the same name: each finds its own.
  await fs.write(
    'courses/Outro/course.md',
    '---\ntype: course\nid: C2\ntitle: Outro\n---\n- [[01-intro]]\n',
  )
  await fs.write('courses/Outro/01-intro.md', lesson('L9', 'Intro do outro', 'C2'))
  await fs.write('courses/Quebrado/course.md', '---\ntitle: [\n---\n- [[x]]\n')
  await fs.write('courses/Binário/course.md', Uint8Array.of(0xc3, 0x28))
  return fs
}

describe('index: courses', () => {
  it('lists each course with its outline, lessons, pending lessons and progress', async () => {
    const fs = await sample()
    const index = await start(fs)
    const courses = await index.courses()
    expect(courses.map((course) => course.path)).toEqual([
      'courses/Binário/course.md',
      'courses/Heap/course.md',
      'courses/Outro/course.md',
      'courses/Quebrado/course.md',
    ])
    const [binary, heap, other, broken] = courses
    expect(heap).toEqual({
      path: 'courses/Heap/course.md',
      dir: 'courses/Heap',
      title: 'Heaps',
      id: 'C1',
      level: 'iniciante',
      language: 'pt',
      origin: { by: 'generated', at: '2026-12-01' },
      description: 'Apresentação.',
      modules: ['Base', 'Prática'],
      lessons: [
        {
          target: '01-intro',
          path: 'courses/Heap/01-intro.md',
          title: 'Intro',
          module: 0,
          id: 'L1',
          done: false,
          activities: [
            { id: 'q-1', kind: 'quiz', attempts: 0, correct: null, everCorrect: false },
            { id: 'c-1', kind: 'card', attempts: 0, correct: null, everCorrect: false },
          ],
          brokenActivities: 2,
          issues: [],
          moduleName: 'Base',
        },
        {
          target: '02-heap',
          path: null,
          title: 'Heap binário',
          module: 0,
          done: false,
          activities: [],
          brokenActivities: 0,
          issues: [],
          moduleName: 'Base',
        },
        {
          target: '03-fila',
          path: 'courses/Heap/03-fila.md',
          title: 'Fila',
          module: 1,
          id: 'L3',
          done: false,
          activities: [],
          brokenActivities: 0,
          issues: [{ field: 'course', message: 'the lesson belongs to the course "OUTRO"' }],
          moduleName: 'Prática',
        },
        {
          target: 'geral',
          path: 'notes/geral.md',
          title: 'geral',
          module: 1,
          id: 'N1',
          done: false,
          activities: [],
          brokenActivities: 0,
          issues: [{ field: 'type', message: 'the note has no "type: lesson"' }],
          moduleName: 'Prática',
        },
        {
          target: 'figura.png',
          path: 'notes/figura.png',
          title: 'figura.png',
          module: 1,
          done: false,
          activities: [],
          brokenActivities: 0,
          issues: [{ field: 'file', message: 'the outline links to a file that is not a note' }],
          moduleName: 'Prática',
        },
      ],
      done: 0,
      total: 5,
      next: { target: '01-intro', path: 'courses/Heap/01-intro.md' },
      size: expect.any(Number) as number,
      mtime: expect.any(Number) as number,
      issues: [],
    })
    expect(other?.lessons.map((entry) => entry.path)).toEqual(['courses/Outro/01-intro.md'])
    expect(broken).toMatchObject({ title: 'Quebrado', issues: [{ field: 'frontmatter' }] })
    expect(broken?.lessons.map((entry) => entry.path)).toEqual([null])
    expect(binary).toMatchObject({ title: 'Binário', issues: [{ field: 'file' }], lessons: [] })
  })

  it('lists the image embeds of a lesson that will not show or not travel with the course', async () => {
    const fs = await sample()
    await fs.write('courses/Heap/assets/ok.png', Uint8Array.of(0x89, 0x50))
    await fs.write('courses/Heap/assets/velho.bmp', Uint8Array.of(1))
    await fs.write(
      'courses/Heap/01-intro.md',
      `${lesson('L1', 'Intro')}![[./assets/ok.png]] ![[./assets/falta.png]] ![[figura.png]] ![[./assets/velho.bmp]] ![[geral]]\n`,
    )
    const index = await start(fs)
    const heap = (await index.courses()).find((course) => course.dir === 'courses/Heap')
    expect(
      heap?.lessons[0]?.mediaProblems?.map((problem) => [problem.target, problem.code]),
    ).toEqual([
      ['./assets/falta.png', 'missing'],
      ['figura.png', 'outside'],
      ['./assets/velho.bmp', 'type'],
    ])
    expect(heap?.lessons[1]?.mediaProblems).toBeUndefined()
  })

  it("gives a lesson's highlighter marks and reports the lesson when they change", async () => {
    const fs = await sample()
    const index = await start(fs)
    expect(await index.marks('L1')).toEqual([])
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))
    const anchor = { exact: 'Texto', prefix: '', suffix: '.', start: 0 }
    const mark = newMarkEvent(
      { lesson: 'L1', course: 'C1', anchor, color: 'green' },
      DEVICE,
      next(),
    )
    const other = newMarkEvent(
      { lesson: 'L9', course: 'C2', anchor, color: 'blue' },
      'win-b2',
      next(),
    )
    await appendEvent(fs, DEVICE, mark)
    await appendEvent(fs, 'win-b2', other)
    const change = newMarkChangeEvent(
      { mark: mark.id, lesson: 'L1', comment: 'ver' },
      DEVICE,
      next(),
    )
    await appendEvent(fs, DEVICE, change)
    await whenIdle(index)
    expect((await index.marks('L1')).map((event) => event.id)).toEqual([mark.id, change.id])
    expect((await index.marks('L9')).map((event) => event.id)).toEqual([other.id])
    const changed = new Set(events.flatMap((event) => event.changed))
    expect(changed).toContain('courses/Heap/01-intro.md')
    expect(changed).toContain('courses/Outro/01-intro.md')
  })

  it('follows the log: lessons done, activity results, the next lesson', async () => {
    const fs = await sample()
    const index = await start(fs)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))
    await appendEvent(
      fs,
      DEVICE,
      newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next()),
    )
    await appendEvent(
      fs,
      DEVICE,
      newActivityEvent(
        { activity: 'q-1', lesson: 'L1', kind: 'quiz', correct: true },
        DEVICE,
        next(),
      ),
    )
    await whenIdle(index)
    // Every course (its progress may have changed) and the lesson whose state did.
    expect(new Set(events.flatMap((event) => event.changed))).toEqual(
      new Set([
        'courses/Binário/course.md',
        'courses/Heap/01-intro.md',
        'courses/Heap/course.md',
        'courses/Outro/course.md',
        'courses/Quebrado/course.md',
      ]),
    )
    const heap = (await index.courses())[1]
    expect(heap).toMatchObject({ done: 1, total: 5, next: { target: '02-heap', path: null } })
    expect(heap?.lessons[0]).toMatchObject({
      done: true,
      activities: [{ id: 'q-1', attempts: 1, correct: true, everCorrect: true }, { id: 'c-1' }],
    })
    // Rebuilding from the files and the log gives the same answer.
    expect(await fullSnapshot(index)).toEqual(await fullSnapshot(await start(fs)))
  })

  it('updates a course when a pending lesson is written, a lesson changes or one goes away', async () => {
    const fs = await sample()
    const index = await start(fs)
    const events: IndexEvent[] = []
    index.subscribe((event) => events.push(event))

    await fs.write('courses/Heap/02-heap.md', lesson('L2', 'Heap', 'C1', card('c-2')))
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('courses/Heap/course.md')
    expect((await index.courses())[1]?.lessons[1]).toMatchObject({
      path: 'courses/Heap/02-heap.md',
      id: 'L2',
    })

    events.length = 0
    await fs.write('notes/geral.md', '---\nid: N1\ntype: lesson\ntitle: Geral\ncourse: C1\n---\n')
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('courses/Heap/course.md')
    expect((await index.courses())[1]?.lessons[3]).toMatchObject({ title: 'Geral', issues: [] })

    events.length = 0
    await fs.remove('courses/Heap/03-fila.md')
    await whenIdle(index)
    expect(events.flatMap((event) => event.changed)).toContain('courses/Heap/course.md')
    expect((await index.courses())[1]?.lessons[2]).toMatchObject({ target: '03-fila', path: null })
    expect(await fullSnapshot(index)).toEqual(await fullSnapshot(await start(fs)))
  })

  it('reads no file on a warm start, and answers the same', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    const first = await start(fs, cache)
    await appendEvent(
      fs,
      DEVICE,
      newLessonDoneEvent({ lesson: 'L3', course: 'C1' }, DEVICE, next()),
    )
    await whenIdle(first)
    const expected = await fullSnapshot(first)
    first.dispose()

    const counted = countReads(fs)
    const warm = await start(counted.fs, cache)
    expect(counted.reads).toEqual(['courses/Binário/course.md'])
    expect(await fullSnapshot(warm)).toEqual(expected)
  })

  it('discards a cache of an older version or with a course record it does not trust', async () => {
    const fs = await sample()
    const cache = createMemoryIndexCache()
    ;(await start(fs, cache)).dispose()
    const stored = await cache.load(VAULT_ID)
    if (stored === null) throw new Error('nothing cached')
    const entries = stored.entries as Record<string, Record<string, unknown>>
    const course = entries['courses/Heap/course.md'] ?? {}
    const corrupt: unknown[] = [
      { ...stored, version: 3 },
      {
        ...stored,
        entries: { ...entries, 'courses/Heap/course.md': { ...course, course: { issues: 'x' } } },
      },
      {
        ...stored,
        entries: {
          ...entries,
          'courses/Heap/01-intro.md': {
            ...entries['courses/Heap/01-intro.md'],
            lesson: { activities: [{ id: '', kind: 'quiz' }] },
          },
        },
      },
    ]
    for (const value of corrupt) {
      await cache.save(VAULT_ID, value as StoredIndex)
      const counted = countReads(fs)
      const index = await start(counted.fs, cache)
      expect(counted.reads.length).toBeGreaterThan(5)
      expect((await index.courses())[1]?.lessons[0]?.activities).toHaveLength(2)
      index.dispose()
    }
  })

  it('never writes to the vault', async () => {
    const fs = await sample()
    const guarded = readOnly(fs)
    const index = await start(guarded.fs)
    await appendEvent(
      fs,
      DEVICE,
      newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next()),
    )
    await whenIdle(index)
    await index.courses()
    await index.rebuild()
    expect(guarded.attempts).toEqual([])
  })
})
