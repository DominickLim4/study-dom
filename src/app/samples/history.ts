import {
  LOG_DIR,
  finishFocus,
  logFilePath,
  newActivityEvent,
  newAttemptEvent,
  newLessonDoneEvent,
  newReviewEvent,
  newRoadmapNodeEvent,
  newStudiedEvent,
  startFocus,
  type FocusSubject,
  type LogEvent,
  type ReviewRating,
} from '@/vault'
import type { WrittenCourse } from './courses'
import { NOTE_IDS, NOTES_DIR } from './notes'
import type { WrittenProblem } from './problems'
import type { SampleMark } from './roadmaps'
import type { Clock, SampleWriter } from './writer'

// Months of study history for the example content: focus sessions (busier lately, a streak up to
// today, a few early mornings and late nights), card reviews whose schedule leaves cards overdue,
// due today and due later, attempts at the problems, lessons and quizzes done, notes studied.
// Written as the log of a device of its own, one file per month, once: a second load finds that
// device's folder and adds nothing. Made up from a fixed seed, so it looks the same every time.

export const SAMPLE_DEVICE = 'exemplos'
const HISTORY_DAYS = 240
const MINUTE = 60_000

/**
 * How a card's reviews go, as [days ago, rating]; each review after the first on the same day
 * comes 10 minutes later. The schedule they leave (with the app's FSRS settings):
 * mature and solid: due weeks ahead; overdue: due days ago; today: due today; soon: in a few days.
 */
export const CARD_PATTERNS = {
  mature: [
    [200, 3],
    [200, 3],
    [196, 3],
    [185, 3],
    [160, 3],
    [110, 3],
    [30, 3],
  ],
  solid: [
    [150, 3],
    [150, 3],
    [146, 3],
    [136, 4],
    [95, 3],
    [20, 3],
  ],
  overdue: [
    [30, 3],
    [30, 3],
    [26, 3],
    [14, 1],
    [14, 3],
  ],
  today: [
    [10, 3],
    [10, 3],
  ],
  soon: [
    [5, 3],
    [5, 3],
  ],
} as const satisfies Record<string, readonly (readonly [number, ReviewRating])[]>

type Pattern = keyof typeof CARD_PATTERNS
/** Cards are given these in turn; `null` leaves a card new. */
const ROTATION: (Pattern | null)[] = [
  'mature',
  'overdue',
  'today',
  'solid',
  'soon',
  null,
  'mature',
  'today',
]

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

export interface HistoryInput {
  problems: WrittenProblem[]
  courses: WrittenCourse[]
  /** Card ids, in a fixed order, that the history reviews. */
  cards: string[]
  /** Blocks of the example roadmaps marked by hand. */
  marks?: SampleMark[]
}

function focusEvents(clock: Clock, events: LogEvent[]): void {
  const next = random(20_261_203)
  const subjects: FocusSubject[] = [
    { kind: 'note', id: NOTE_IDS.grafos, path: `${NOTES_DIR}/Algoritmos/Grafos.md` },
    { kind: 'note', id: NOTE_IDS.listas, path: `${NOTES_DIR}/Python/Listas e dicionários.md` },
    { kind: 'note', id: NOTE_IDS.git, path: `${NOTES_DIR}/Git/Comandos do dia a dia.md` },
  ]
  let mornings = 0
  let nights = 0
  for (let ago = HISTORY_DAYS; ago >= 1; ago--) {
    // Quiet at first, busier over the last months; the last two weeks without a gap.
    const busy = ago > 160 ? 0.35 : ago > 90 ? 0.55 : ago > 30 ? 0.75 : 0.85
    const weekend = [0, 6].includes(clock.ago(ago).getDay())
    if (ago > 14 && next() > busy * (weekend ? 0.6 : 1)) continue
    const pick = next()
    let hour = 18 + Math.floor(next() * 4)
    if (pick < 0.1 || (mornings < 6 && ago % 23 === 0)) hour = 6
    else if (pick < 0.18 || (nights < 6 && ago % 29 === 0)) hour = 23
    if (hour === 6) mornings++
    if (hour === 23) nights++
    let start = clock.ago(ago, hour, Math.floor(next() * 30)).getTime()
    const sessions = 1 + Math.floor(next() * (busy > 0.7 ? 3 : 2))
    for (let session = 0; session < sessions; session++) {
      const minutes = [25, 25, 50, 45, 30, 90, 60][Math.floor(next() * 7)] ?? 25
      const subject = next() < 0.3 ? subjects[Math.floor(next() * subjects.length)] : undefined
      const focus = startFocus(
        {
          device: SAMPLE_DEVICE,
          plannedMs: minutes * MINUTE,
          ...(subject === undefined ? {} : { subject }),
        },
        new Date(start),
      )
      const finish = finishFocus(focus, new Date(start + minutes * MINUTE))
      if (finish.status === 'event') events.push(finish.event)
      start += (minutes + 10) * MINUTE
    }
  }
  // Today: one session that ended a little before now, when it fits in today.
  const end = clock.now.getTime() - 15 * MINUTE
  const begin = end - 25 * MINUTE
  if (new Date(begin).getDate() === clock.now.getDate()) {
    const finish = finishFocus(
      startFocus({ device: SAMPLE_DEVICE, plannedMs: 25 * MINUTE }, new Date(begin)),
      new Date(end),
    )
    if (finish.status === 'event') events.push(finish.event)
  }
}

function reviewEvents(clock: Clock, cards: string[], events: LogEvent[]): void {
  cards.forEach((card, index) => {
    const pattern = ROTATION[index % ROTATION.length] ?? null
    if (pattern === null) return
    let previous = -1
    let offset = 0
    for (const [ago, rating] of CARD_PATTERNS[pattern]) {
      offset = ago === previous ? offset + 10 : 0
      previous = ago
      const at = new Date(clock.ago(ago, 20, 5).getTime() + (offset + (index % 7)) * MINUTE)
      events.push(newReviewEvent({ item: card, kind: 'card', rating }, SAMPLE_DEVICE, at))
    }
  })
}

function problemEvents(clock: Clock, problems: WrittenProblem[], events: LogEvent[]): void {
  for (const problem of problems) {
    problem.attempts.forEach(([ago, passed], index) => {
      const solved = passed === problem.total
      events.push(
        newAttemptEvent(
          {
            problem: problem.id,
            solution: problem.solution,
            lang: problem.lang,
            passed,
            total: problem.total,
            durationMs: (12 + ((index * 7) % 20)) * MINUTE,
            ...(solved ? { rating: 'ok' as const } : {}),
          },
          SAMPLE_DEVICE,
          clock.ago(ago, 7, 10 + index * 25),
        ),
      )
    })
  }
}

function courseEvents(clock: Clock, courses: WrittenCourse[], events: LogEvent[]): void {
  const starts: Record<string, number> = { python: 110, git: 75, estruturas: 5 }
  for (const course of courses) {
    const first = starts[course.key] ?? 30
    course.lessons.slice(0, course.done).forEach((lesson, index) => {
      const ago = Math.max(0, first - index * 6)
      const at = clock.ago(ago, 19, 30)
      lesson.quizzes.forEach((quiz, position) => {
        events.push(
          newActivityEvent(
            {
              activity: quiz,
              lesson: lesson.id,
              kind: 'quiz',
              correct: position !== 1 || index !== 0,
            },
            SAMPLE_DEVICE,
            new Date(at.getTime() + position * MINUTE),
          ),
        )
      })
      events.push(
        newLessonDoneEvent(
          { lesson: lesson.id, course: course.id },
          SAMPLE_DEVICE,
          new Date(at.getTime() + 10 * MINUTE),
        ),
      )
    })
  }
}

function studiedEvents(clock: Clock, events: LogEvent[]): void {
  const studied: [string, number][] = [
    [NOTE_IDS.variaveis, 100],
    [NOTE_IDS.listas, 88],
    [NOTE_IDS.funcoes, 70],
    [NOTE_IDS.complexidade, 50],
    [NOTE_IDS.buscaBinaria, 44],
    [NOTE_IDS.grafos, 25],
    [NOTE_IDS.pilhas, 1],
  ]
  for (const [note, ago] of studied) {
    events.push(newStudiedEvent({ note }, SAMPLE_DEVICE, clock.ago(ago, 21, 40)))
  }
}

/** The items an event points at; an event is kept only when they are this content's own. */
function itemsOf(event: LogEvent): string[] {
  switch (event.type) {
    case 'attempt':
      return [event.problem]
    case 'review':
      return [event.item]
    case 'lesson-done':
      return [event.lesson, event.course]
    case 'activity':
      return [event.activity]
    case 'studied':
      return [event.note]
    case 'roadmap-node':
      return [event.track]
    default:
      return []
  }
}

/** Writes the history, once; the number of events written (0 when it was already there). */
export async function writeHistory(writer: SampleWriter, input: HistoryInput): Promise<number> {
  if (await writer.exists(`${LOG_DIR}/${SAMPLE_DEVICE}`)) return 0
  const { clock } = writer
  const events: LogEvent[] = []
  focusEvents(clock, events)
  reviewEvents(clock, input.cards, events)
  problemEvents(clock, input.problems, events)
  courseEvents(clock, input.courses, events)
  studiedEvents(clock, events)
  for (const mark of input.marks ?? []) {
    const { track, node, status } = mark
    events.push(
      newRoadmapNodeEvent({ track, node, status }, SAMPLE_DEVICE, clock.ago(mark.ago, 21, 10)),
    )
  }
  const kept = events
    .filter((event) => itemsOf(event).every((id) => writer.owned.has(id)))
    .filter((event) => event.at <= clock.now.toISOString())
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1))
  const files = new Map<string, string[]>()
  for (const event of kept) {
    const path = logFilePath(SAMPLE_DEVICE, event.at)
    const lines = files.get(path) ?? []
    lines.push(JSON.stringify(event))
    files.set(path, lines)
  }
  let written = 0
  for (const [path, lines] of files) {
    if (await writer.file(path, `${lines.join('\n')}\n`)) written += lines.length
  }
  return written
}
