import { studyStreak } from '@/vault/activity-summary'
import type { BadgeState } from './badges'
import { dateOfDay, dayNumber, localCalendar, weekdayOf } from './calendar'
import type { DayStats, ItemDetail, ItemKind, ProfileModel, ProfileTotals } from './model'
import { levelOf, type Award, type Level, type PointsByRule } from './points'

// The views the profile screen reads, from a ProfileModel at a moment: the summary (totals, level,
// badges, the activity grid, the per-day series) and the history, a page at a time.

/** Weeks the activity grid shows, the current one included. */
export const GRID_WEEKS = 53
/** Columns of the grid start on Sunday, as calendars do in Brazil (and as GitHub's grid does). */
export const GRID_WEEK_START = 'sunday'

export type GridLevel = 0 | 1 | 2 | 3 | 4

export interface GridCell {
  /** 'AAAA-MM-DD' */
  date: string
  /** 0 Sunday … 6 Saturday: the row. */
  weekday: number
  /** 0-based column, oldest week first. */
  week: number
  /** The day's activity value (see DayStats.value); 0 for a day with nothing. */
  value: number
  level: GridLevel
  /** What happened that day, for the tooltip; null for a day with nothing. */
  stats: DayStats | null
}

export interface ActivityGrid {
  /** The Sunday that starts the first column. */
  start: string
  /** Today, the last cell; days after it in the current week are not cells. */
  end: string
  weekStart: typeof GRID_WEEK_START
  weeks: number
  /** Every day from `start` to `end`, oldest first. */
  cells: GridCell[]
  /**
   * Upper bounds of levels 1, 2 and 3: the 25th, 50th and 75th percentiles of the values of the
   * days with activity in the grid. Level 4 is above the third; 0 is a day with nothing.
   */
  thresholds: [number, number, number]
  activeDays: number
  max: number
}

export interface ProfileSummary {
  now: string
  /** 'AAAA-MM-DD' in the time zone asked for. */
  today: string
  timeZone: string | null
  /** The points table these numbers follow (POINTS_RULES_V1.version). */
  rulesVersion: number
  totals: ProfileTotals
  streak: { current: number; longest: number }
  level: Level
  /** When the current level was reached; null at level 1. */
  levelReachedAt: string | null
  pointsByRule: PointsByRule
  badges: BadgeState[]
  grid: ActivityGrid
  /** Every day with something, oldest first. */
  series: DayStats[]
}

/** The value at the share `p` of the sorted list: the nearest-rank percentile. */
function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0
}

/** The activity grid of the GRID_WEEKS weeks ending on `today` ('AAAA-MM-DD'). */
export function activityGrid(model: ProfileModel, today: string): ActivityGrid {
  const end = dayNumber(today)
  const start = end - weekdayOf(end) - (GRID_WEEKS - 1) * 7
  const values: number[] = []
  for (let day = start; day <= end; day++) {
    const value = model.days.get(day)?.value ?? 0
    if (value > 0) values.push(value)
  }
  values.sort((a, b) => a - b)
  const thresholds: [number, number, number] = [
    percentile(values, 0.25),
    percentile(values, 0.5),
    percentile(values, 0.75),
  ]
  const cells: GridCell[] = []
  for (let day = start; day <= end; day++) {
    const stats = model.days.get(day) ?? null
    const value = stats?.value ?? 0
    const level: GridLevel =
      value <= 0
        ? 0
        : value <= thresholds[0]
          ? 1
          : value <= thresholds[1]
            ? 2
            : value <= thresholds[2]
              ? 3
              : 4
    cells.push({
      date: dateOfDay(day),
      weekday: weekdayOf(day),
      week: Math.floor((day - start) / 7),
      value,
      level,
      stats: stats === null ? null : { ...stats },
    })
  }
  return {
    start: dateOfDay(start),
    end: today,
    weekStart: GRID_WEEK_START,
    weeks: GRID_WEEKS,
    cells,
    thresholds,
    activeDays: values.length,
    max: values[values.length - 1] ?? 0,
  }
}

/** The local calendar date of `now` in the model's time zone. */
export function todayOf(model: ProfileModel, now: Date): string {
  return dateOfDay(localCalendar(model.timeZone).at(now.getTime()).day)
}

export function profileSummary(model: ProfileModel, now: Date): ProfileSummary {
  const today = todayOf(model, now)
  return {
    now: now.toISOString(),
    today,
    timeZone: model.timeZone ?? null,
    rulesVersion: model.rules.version,
    totals: { ...model.totals, solvedByDifficulty: { ...model.totals.solvedByDifficulty } },
    streak: studyStreak(model.studiedDates, today),
    level: levelOf(model.totals.points),
    levelReachedAt: model.levelReachedAt,
    pointsByRule: { ...model.pointsByRule },
    badges: model.badges.states(model.measures),
    grid: activityGrid(model, today),
    series: [...model.days.entries()].sort(([a], [b]) => a - b).map(([, stats]) => ({ ...stats })),
  }
}

// ---- history ----------------------------------------------------------------------------------

/** What a history entry refers to. */
export interface HistoryItem {
  kind: 'note' | 'problem' | 'lesson' | 'course' | 'drawing' | 'card' | 'activity' | 'post' | 'deck'
  id?: string
  path?: string
  /** From the index when the item is still there. */
  title?: string
}

/** The title and place of an item as the index has it now; null when it is not there. */
export type TitleLookup = (item: HistoryItem) => { title: string; path?: string } | null

export interface HistoryEntry {
  id: string
  at: string
  /** The local day it belongs to, 'AAAA-MM-DD'. */
  date: string
  kind: ItemKind
  /** What happened, in words. */
  label: string
  /** null for a focus session without a subject. */
  item: HistoryItem | null
  detail: ItemDetail
  points: number
  awards: Award[]
}

export interface HistoryPage {
  /** Newest first, grouped by local day; a day may continue on the next page. */
  days: { date: string; entries: HistoryEntry[] }[]
  /** Pass it to read the next (older) page; null on the last one. */
  next: string | null
  /** Items in the whole history. */
  total: number
}

export const HISTORY_PAGE = { default: 50, max: 200 } as const

function labelOf(detail: ItemDetail): string {
  switch (detail.kind) {
    case 'focus':
      return 'Sessão de foco'
    case 'review':
      return detail.reviewKind === 'card' ? 'Revisão de cartão' : 'Revisão de problema'
    case 'attempt':
      return detail.firstSolve ? 'Problema resolvido' : 'Tentativa de problema'
    case 'activity':
      return detail.activityKind === 'quiz' ? 'Resposta de quiz' : 'Exercício executado'
    case 'lesson-done':
      return detail.completed.length > 0 ? 'Aula concluída e curso concluído' : 'Aula concluída'
    case 'studied':
      return 'Nota estudada'
    case 'post':
      return 'Post publicado'
    case 'deck':
      return 'Pacote de flashcards criado'
  }
}

function itemOf(detail: ItemDetail): HistoryItem | null {
  switch (detail.kind) {
    case 'focus': {
      const subject = detail.subject
      if (subject === undefined) return null
      const item: HistoryItem = { kind: subject.kind }
      if (subject.id !== undefined) item.id = subject.id
      if (subject.path !== undefined) item.path = subject.path
      return item
    }
    case 'review':
      return { kind: detail.reviewKind, id: detail.item }
    case 'attempt':
      return { kind: 'problem', id: detail.problem }
    case 'activity':
      return detail.lesson === undefined
        ? { kind: 'activity', id: detail.activity }
        : { kind: 'lesson', id: detail.lesson }
    case 'lesson-done':
      return { kind: 'lesson', id: detail.lesson }
    case 'studied':
      return { kind: 'note', id: detail.note }
    case 'post':
      return { kind: 'post', path: detail.path, title: detail.title }
    case 'deck':
      return { kind: 'deck', id: detail.id, path: detail.dir, title: detail.title }
  }
}

const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|(.+)$/su

function compareKey(item: { at: string; id: string }, at: string, id: string): number {
  if (item.at !== at) return item.at < at ? -1 : 1
  return item.id < id ? -1 : item.id > id ? 1 : 0
}

/**
 * A page of the history, newest first: `limit` items (HISTORY_PAGE.default; at most
 * HISTORY_PAGE.max) older than `cursor` (from the previous page's `next`; none for the newest).
 * Throws RangeError for a cursor this function did not make.
 */
export function historyPage(
  model: ProfileModel,
  lookup: TitleLookup,
  options: { cursor?: string | null; limit?: number } = {},
): HistoryPage {
  const limit = Math.min(
    HISTORY_PAGE.max,
    Math.max(1, Math.floor(options.limit ?? HISTORY_PAGE.default)),
  )
  const { items } = model
  let end = items.length
  if (options.cursor !== undefined && options.cursor !== null) {
    const match = CURSOR.exec(options.cursor)
    if (match === null) throw new RangeError('not a history cursor')
    const [, at = '', id = ''] = match
    // The first item at or after the cursor; the page is what comes before it.
    let low = 0
    let high = items.length
    while (low < high) {
      const middle = (low + high) >> 1
      const item = items[middle]
      if (item !== undefined && compareKey(item, at, id) < 0) low = middle + 1
      else high = middle
    }
    end = low
  }
  const start = Math.max(0, end - limit)
  const days: HistoryPage['days'] = []
  for (let index = end - 1; index >= start; index--) {
    const item = items[index]
    if (item === undefined) continue
    const ref = itemOf(item.detail)
    const found = ref === null ? null : lookup(ref)
    if (ref !== null && found !== null) {
      ref.title = found.title
      if (found.path !== undefined) ref.path = found.path
    }
    const date = dateOfDay(item.day)
    const entry: HistoryEntry = {
      id: item.id,
      at: item.at,
      date,
      kind: item.detail.kind,
      label: labelOf(item.detail),
      item: ref,
      detail: item.detail,
      points: item.points,
      awards: item.awards.map((award) => ({ ...award })),
    }
    const last = days[days.length - 1]
    if (last?.date === date) last.entries.push(entry)
    else days.push({ date, entries: [entry] })
  }
  const first = items[start]
  return {
    days,
    next: start > 0 && first !== undefined ? `${first.at}|${first.id}` : null,
    total: items.length,
  }
}
