import type { Stat, VaultFS, VaultPath } from '@/platform/types'
import { appendToDailyNote, sectionText } from './daily-append'
import { localDate } from './dates'
import type { IndexedTask } from './indexer/types'
import type { DayStats } from './profile/model'
import { scanBody } from './scan'

// "Fechar o dia" › "Fechar": the day's numbers in one short sentence, the tasks done today and
// those for tomorrow, and what the person wrote in "Como foi?", appended to today's daily note
// (created as the app creates it) under '## Fechamento'. Only appended, with the discipline of
// appendToDailyNote: nothing the daily note held is rewritten.
//
// Closing again the same day adds another section, '## Fechamento (22:05)' with the local time,
// after the first: what was written at the first closing stays as it was. The numbers of a later
// section are the whole day's again (the sections are read on their own, not added up).

/** The heading of the section: '## Fechamento', then '## Fechamento (HH:MM)' on the same day. */
export const DAY_CLOSE_HEADING = 'Fechamento'

/** Tasks named in a line; the rest are counted. */
const TASKS_NAMED = 8

/** What the day held, from the log (through the profile's day) and from the tasks. */
export interface DayCloseFacts {
  focusMinutes: number
  reviews: number
  /** Problems with an attempt today, each once. */
  problemsTried: number
  /** Problems that passed every case today, each once. */
  problemsSolved: number
  /** Lessons concluded for the first time today. */
  lessons: number
  points: number
  /** What a person reads of each task (see ParsedTask.text). */
  tasksDone: string[]
  tasksTomorrow: string[]
}

/** The calendar date after `date` ('AAAA-MM-DD'). */
function nextDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return localDate(new Date(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1, 12))
}

/**
 * The facts of `today` ('AAAA-MM-DD'): the numbers of its day in the profile (undefined: nothing
 * happened), the tasks checked today (by their '@done' date) and the open ones due tomorrow.
 */
export function dayCloseFacts(
  stats: DayStats | undefined,
  tasks: readonly IndexedTask[],
  today: string,
): DayCloseFacts {
  const tomorrow = nextDate(today)
  return {
    focusMinutes: stats?.focusMinutes ?? 0,
    reviews: stats?.reviews ?? 0,
    problemsTried: stats?.problemsTried ?? 0,
    problemsSolved: stats?.problemsPassed ?? 0,
    lessons: stats?.lessons ?? 0,
    points: stats?.points ?? 0,
    tasksDone: tasks.filter((task) => task.checked && task.done === today).map((task) => task.text),
    tasksTomorrow: tasks
      .filter((task) => !task.checked && task.due === tomorrow)
      .map((task) => task.text),
  }
}

const number = new Intl.NumberFormat('pt-BR')
const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' })
const count = (n: number, one: string, many: string) =>
  `${number.format(n)} ${n === 1 ? one : many}`

/** The day's numbers in one sentence, leaving out what did not happen. */
function daySentence(facts: DayCloseFacts): string {
  const parts: string[] = []
  if (facts.focusMinutes > 0) {
    parts.push(count(facts.focusMinutes, 'minuto de foco', 'minutos de foco'))
  }
  if (facts.reviews > 0) parts.push(count(facts.reviews, 'revisão', 'revisões'))
  if (facts.problemsTried > 0) {
    const tried = count(facts.problemsTried, 'problema tentado', 'problemas tentados')
    parts.push(
      facts.problemsSolved > 0
        ? `${tried} (${count(facts.problemsSolved, 'resolvido', 'resolvidos')})`
        : tried,
    )
  }
  if (facts.lessons > 0) parts.push(count(facts.lessons, 'aula concluída', 'aulas concluídas'))
  if (facts.points > 0) parts.push(count(facts.points, 'ponto', 'pontos'))
  return parts.length === 0 ? 'Hoje: nenhum estudo registrado.' : `Hoje: ${list.format(parts)}.`
}

/** Tasks on one line, each on one line of its own text; the ones past TASKS_NAMED counted. */
function taskLine(label: string, tasks: readonly string[]): string | null {
  const names = tasks.map((task) => task.replace(/\s+/gu, ' ').trim()).filter((task) => task !== '')
  if (names.length === 0) return null
  const shown = names.slice(0, TASKS_NAMED)
  const rest = names.length - shown.length
  return `${label}: ${shown.join('; ')}${rest > 0 ? `; e mais ${number.format(rest)}` : ''}.`
}

/**
 * The section for the day: its heading (with `time`, 'HH:MM', when `before` sections closed the day
 * already), the day's sentence, the tasks done and those for tomorrow, then the person's text
 * (trimmed, LF line breaks, no trailing spaces), each a paragraph of its own.
 */
export function dayCloseSection(
  facts: DayCloseFacts,
  text: string,
  { before, time }: { before: number; time: string },
): string {
  const heading = before > 0 ? `## ${DAY_CLOSE_HEADING} (${time})` : `## ${DAY_CLOSE_HEADING}`
  const paragraphs = [
    heading,
    daySentence(facts),
    taskLine('Tarefas concluídas', facts.tasksDone),
    taskLine('Para amanhã', facts.tasksTomorrow),
    sectionText(text),
  ].filter((paragraph): paragraph is string => paragraph !== null && paragraph !== '')
  return `${paragraphs.join('\n\n')}\n`
}

const CLOSING_LINE = new RegExp(`^## ${DAY_CLOSE_HEADING}(?: \\(\\d{2}:\\d{2}\\))?[ \\t]*$`, 'u')

/** The closing headings in a daily note's body, outside code blocks and comments. */
export function countDayClosings(body: string): number {
  const spans = scanBody(body).spans.filter((span) => span.kind !== 'wikilink')
  let found = 0
  let start = 0
  for (const line of body.split('\n')) {
    const at = start
    start += line.length + 1
    if (!CLOSING_LINE.test(line.replace(/\r$/u, ''))) continue
    if (spans.some((span) => span.start <= at && at < span.end)) continue
    found++
  }
  return found
}

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/**
 * Appends the closing of the day to today's daily note (local date of `now`), creating it when
 * missing; a second closing the same day is a second section (see dayCloseSection). Refused with
 * DailyAppendError when the text leaves a block open or the daily note ends inside one; nothing is
 * written then. A change of the daily note in between is read again and appended to.
 */
export function appendDayClose(
  fs: VaultFS,
  facts: DayCloseFacts,
  text: string,
  now: Date = new Date(),
): Promise<{ path: VaultPath; stat: Stat }> {
  const time = clock(now)
  return appendToDailyNote(
    fs,
    (body) => dayCloseSection(facts, text, { before: countDayClosings(body), time }),
    now,
  )
}
