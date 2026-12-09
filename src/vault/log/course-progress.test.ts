import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { courseProgress } from './course-progress'
import {
  InvalidEventError,
  newActivityEvent,
  newAttemptEvent,
  newLessonDoneEvent,
  type LogEvent,
} from './events'
import { appendEvent, mergeEvents, parseLog, readEvents } from './log'
import { problemProgress } from './progress'

const DEVICE = 'mac-a1'
let clock = Date.UTC(2026, 11, 1, 10, 0)
const next = () => new Date((clock += 60_000))

describe('lesson-done and activity events', () => {
  it('are written and read back like every event', async () => {
    const fs = createMemoryVaultFS()
    const done = newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next())
    const quiz = newActivityEvent(
      { activity: 'q-1', lesson: 'L1', kind: 'quiz', correct: true },
      DEVICE,
      next(),
    )
    const run = newActivityEvent(
      { activity: 'e-1', kind: 'exercise', correct: false, passed: 1, total: 3 },
      DEVICE,
      next(),
    )
    for (const event of [done, quiz, run])
      expect((await appendEvent(fs, DEVICE, event)).status).toBe('appended')
    const read = await readEvents(fs)
    expect(read.events).toEqual([done, quiz, run])
    expect(read.skipped).toEqual([])
    expect(done).toMatchObject({ v: 1, type: 'lesson-done', device: DEVICE })
  })

  it('refuses events the log could not use', () => {
    expect(() => newLessonDoneEvent({ lesson: '', course: 'C1' }, DEVICE)).toThrow(
      InvalidEventError,
    )
    expect(() =>
      newActivityEvent({ activity: 'q', kind: 'card' as 'quiz', correct: true }, DEVICE),
    ).toThrow(InvalidEventError)
    expect(() =>
      newActivityEvent({ activity: 'e', kind: 'exercise', correct: true, passed: 2 }, DEVICE),
    ).toThrow(InvalidEventError)
    expect(() =>
      newActivityEvent(
        { activity: 'e', kind: 'exercise', correct: true, passed: 4, total: 3 },
        DEVICE,
      ),
    ).toThrow(InvalidEventError)
  })

  it('carries the topic of a question of the bank in place of a lesson', async () => {
    const fs = createMemoryVaultFS()
    const answer = newActivityEvent(
      { activity: 'q-9', topic: 'questions/Redes/TCP.md', kind: 'quiz', correct: false },
      DEVICE,
      next(),
    )
    expect(answer).toMatchObject({ topic: 'questions/Redes/TCP.md', kind: 'quiz' })
    expect((await appendEvent(fs, DEVICE, answer)).status).toBe('appended')
    expect((await readEvents(fs)).events).toEqual([answer])
  })

  it('refuses a topic beside a lesson, and a topic that is not a vault path', () => {
    expect(() =>
      newActivityEvent(
        { activity: 'q', lesson: 'L1', topic: 'questions/a.md', kind: 'quiz', correct: true },
        DEVICE,
      ),
    ).toThrow(InvalidEventError)
    for (const topic of [
      '',
      '/questions/a.md',
      'questions//a.md',
      'a'.repeat(4097),
      // Always a topic of the bank: a file under questions/.
      'notes/a.md',
      'questions',
      'questions/a.txt',
      'questionsx/a.md',
    ]) {
      expect(() =>
        newActivityEvent({ activity: 'q', topic, kind: 'quiz', correct: true }, DEVICE),
      ).toThrow(InvalidEventError)
    }
  })

  it('still skips unknown event types, and problems ignore the new ones', () => {
    const attempt = newAttemptEvent(
      { problem: 'P1', solution: 's.py', lang: 'py', passed: 1, total: 1, durationMs: 5 },
      DEVICE,
      next(),
    )
    const done = newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next())
    const future = { ...done, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K9', type: 'focus', durationMs: 1 }
    const bytes = new TextEncoder().encode(
      [attempt, done, future].map((event) => JSON.stringify(event)).join('\n'),
    )
    const parsed = parseLog(bytes, 'log.jsonl')
    expect(parsed.events).toEqual([attempt, done])
    expect(parsed.skipped).toEqual([{ path: 'log.jsonl', line: 3, reason: 'shape' }])
    expect(problemProgress(parsed.events).get('P1')?.status).toBe('solved')
  })
})

describe('courseProgress', () => {
  it('keeps the first time a lesson was done and the history of each activity', () => {
    const events: LogEvent[] = [
      newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, DEVICE, next()),
      newActivityEvent({ activity: 'q-1', kind: 'quiz', correct: false }, DEVICE, next()),
      newActivityEvent({ activity: 'q-1', kind: 'quiz', correct: true }, 'win-b2', next()),
      newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, 'win-b2', next()),
      newActivityEvent({ activity: 'q-1', kind: 'quiz', correct: false }, DEVICE, next()),
    ]
    const progress = courseProgress(events)
    expect(progress.lessonsDone).toEqual(new Map([['L1', events[0]?.at]]))
    expect(progress.activities.get('q-1')).toEqual({
      attempts: 3,
      correct: false,
      everCorrect: true,
      lastAt: events[4]?.at,
    })
  })

  it('counts a duplicated event once and gives the same answer in any file order', () => {
    const a = newActivityEvent({ activity: 'q-1', kind: 'quiz', correct: true }, DEVICE, next())
    const b = newLessonDoneEvent({ lesson: 'L1', course: 'C1' }, 'win-b2', next())
    const one = courseProgress(mergeEvents([[a, b], [a]]).events)
    const other = courseProgress(mergeEvents([[b], [a], [a, b]]).events)
    expect(one).toEqual(other)
    expect(one.activities.get('q-1')?.attempts).toBe(1)
  })
})
