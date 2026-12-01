import type { IndexedTask, TaskPriority } from '@/vault'

// The three task views as pure functions of the index's tasks and today's local date
// ('AAAA-MM-DD'). Dates compare as strings: the format sorts like the calendar.

export const TASK_VIEWS = ['hoje', 'proximas', 'por-nota'] as const
export type TaskViewName = (typeof TASK_VIEWS)[number]

export function isTaskView(value: unknown): value is TaskViewName {
  return typeof value === 'string' && (TASK_VIEWS as readonly string[]).includes(value)
}

/** A task's identity in a list: its note and line. Stays put while the line's text changes. */
export function taskKey(task: Pick<IndexedTask, 'path' | 'line'>): string {
  return `${task.path}\n${String(task.line)}`
}

const priorityRank: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 }

function rankOf(task: IndexedTask): number {
  return task.priority === undefined ? 3 : priorityRank[task.priority]
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** The order the index gives: note path, then line. */
function byPlace(a: IndexedTask, b: IndexedTask): number {
  return a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1
}

function byPriority(a: IndexedTask, b: IndexedTask): number {
  return rankOf(a) - rankOf(b)
}

function compareDates(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  return a < b ? -1 : 1
}

export interface TodayTask {
  task: IndexedTask
  overdue: boolean
}

/**
 * Hoje: open tasks due today or earlier. Overdue ones first, then by priority, then the earlier
 * date, then where they are written.
 */
export function todayView(tasks: readonly IndexedTask[], today: string): TodayTask[] {
  return tasks
    .filter((task) => !task.checked && task.due !== undefined && task.due <= today)
    .map((task) => ({ task, overdue: (task.due ?? today) < today }))
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        byPriority(a.task, b.task) ||
        compareDates(a.task.due, b.task.due) ||
        byPlace(a.task, b.task),
    )
}

export interface DayGroup {
  /** The day, 'AAAA-MM-DD'; null for the tasks without a date. */
  date: string | null
  tasks: IndexedTask[]
}

/** Próximas: open tasks with a date after today, one group per day; then the ones without a date. */
export function upcomingView(tasks: readonly IndexedTask[], today: string): DayGroup[] {
  const open = tasks.filter((task) => !task.checked)
  const byDay = new Map<string, IndexedTask[]>()
  for (const task of open) {
    if (task.due === undefined || task.due <= today) continue
    const list = byDay.get(task.due)
    if (list === undefined) byDay.set(task.due, [task])
    else list.push(task)
  }
  const groups: DayGroup[] = [...byDay.keys()].sort().map((date) => ({
    date,
    tasks: (byDay.get(date) ?? []).sort((a, b) => byPriority(a, b) || byPlace(a, b)),
  }))
  const undated = open
    .filter((task) => task.due === undefined)
    .sort((a, b) => byPriority(a, b) || byPlace(a, b))
  if (undated.length > 0) groups.push({ date: null, tasks: undated })
  return groups
}

export interface NoteGroup {
  path: string
  title: string
  /** Every task of the note in the order it is written, so nesting reads as in the note. */
  tasks: IndexedTask[]
  open: number
  done: number
}

/**
 * Por nota: every task, grouped by its note. Notes with open tasks first, then by title; inside a
 * note, the order of the text.
 */
export function byNoteView(tasks: readonly IndexedTask[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>()
  for (const task of tasks) {
    let group = groups.get(task.path)
    if (group === undefined) {
      group = { path: task.path, title: task.title, tasks: [], open: 0, done: 0 }
      groups.set(task.path, group)
    }
    group.tasks.push(task)
    if (task.checked) group.done++
    else group.open++
  }
  for (const group of groups.values()) group.tasks.sort(byPlace)
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.open > 0) - Number(a.open > 0) ||
      collator.compare(a.title, b.title) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  )
}

/**
 * The tasks of a note group that show while its done tasks are folded: the open ones, and a done
 * task only when an open task is nested under it (so nesting still reads right).
 */
export function visibleWhileFolded(tasks: readonly IndexedTask[]): IndexedTask[] {
  const keep = new Set<IndexedTask>()
  const parents: IndexedTask[] = []
  for (const task of tasks) {
    parents.length = Math.min(parents.length, task.depth)
    if (!task.checked) {
      keep.add(task)
      for (const parent of parents) keep.add(parent)
    }
    parents[task.depth] = task
  }
  return tasks.filter((task) => keep.has(task))
}

export interface TaskFacts {
  /** Open tasks due today or earlier. */
  today: number
  /** Of those, the ones due before today. */
  overdue: number
  /** Open tasks anywhere. */
  open: number
  /** Every task, done or not. */
  total: number
  /** The nearest date after today of an open task; null when none has one. */
  nextDue: string | null
}

export function taskFacts(tasks: readonly IndexedTask[], today: string): TaskFacts {
  let due = 0
  let overdue = 0
  let open = 0
  let nextDue: string | null = null
  for (const task of tasks) {
    if (task.checked) continue
    open++
    if (task.due === undefined) continue
    if (task.due <= today) {
      due++
      if (task.due < today) overdue++
    } else if (nextDue === null || task.due < nextDue) {
      nextDue = task.due
    }
  }
  return { today: due, overdue, open, total: tasks.length, nextDue }
}

// ---- calendar arithmetic on local dates ------------------------------------------------------

function parts(date: string): [number, number, number] {
  const [year, month, day] = date.split('-').map(Number)
  return [year ?? 1970, month ?? 1, day ?? 1]
}

function format(date: Date): string {
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A local calendar date at noon, safe from daylight-saving jumps. */
export function dateAt(date: string): Date {
  const [year, month, day] = parts(date)
  const value = new Date(2000, month - 1, day, 12)
  value.setFullYear(year)
  return value
}

export function addDays(date: string, days: number): string {
  const value = dateAt(date)
  value.setDate(value.getDate() + days)
  return format(value)
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysFrom(from: string, to: string): number {
  return Math.round((dateAt(to).getTime() - dateAt(from).getTime()) / 86_400_000)
}

/** The Monday after `today` (a week from today when today is a Monday). */
export function nextWeek(today: string): string {
  const weekday = dateAt(today).getDay()
  return addDays(today, (8 - weekday) % 7 || 7)
}
