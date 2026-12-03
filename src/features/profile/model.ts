import type {
  ActivityGrid,
  BadgeState,
  BadgeTier,
  DayStats,
  GridCell,
  Level,
  PointsRule,
  ProfileSummary,
} from '@/vault'
import { GOAL_SENTENCES, profileStrings as text } from './strings'

// What the profile screen shows, worked out from the summary: pure, so it is tested in Node.

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const

const SHORT_MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const

const WEEKDAY_NAMES = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
] as const

/** Year, month (1–12) and day of an 'AAAA-MM-DD'. */
function parts(date: string): [number, number, number] {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number)
  return [year, month, day]
}

/** Days between two 'AAAA-MM-DD' (b − a), by the calendar, not by the clock. */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = parts(a)
  const [yb, mb, db] = parts(b)
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000)
}

function weekdayOf(date: string): number {
  const [year, month, day] = parts(date)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** "3 de dezembro de 2026"; the year left out when it is `currentYear`. */
export function longDate(date: string, currentYear?: number): string {
  const [year, month, day] = parts(date)
  const base = `${String(day)} de ${MONTHS[month - 1] ?? ''}`
  return year === currentYear ? base : `${base} de ${String(year)}`
}

/** "quarta, 3 de dezembro" for the grid and the history. */
export function dayTitle(date: string, today: string): string {
  const [thisYear] = parts(today)
  return `${WEEKDAY_NAMES[weekdayOf(date)] ?? ''}, ${longDate(date, thisYear)}`
}

/** "Hoje", "Ontem" or the day's title, for the history's day headings. */
export function historyDay(date: string, today: string): string {
  const ago = daysBetween(date, today)
  if (ago === 0) return text.history.today
  if (ago === 1) return text.history.yesterday
  const title = dayTitle(date, today)
  return title.charAt(0).toUpperCase() + title.slice(1)
}

/** What happened on a day, one phrase per kind of study, in the order of a study day. */
export function dayBreakdown(stats: DayStats | null): string[] {
  if (stats === null) return []
  const lines: string[] = []
  if (stats.focusSessions > 0) lines.push(text.grid.focus(stats.focusSessions, stats.focusMinutes))
  if (stats.reviews > 0) lines.push(text.grid.reviews(stats.reviews))
  if (stats.attempts > 0) lines.push(text.grid.attempts(stats.attempts))
  if (stats.solved > 0) lines.push(text.grid.solved(stats.solved))
  if (stats.activities > 0) lines.push(text.grid.activities(stats.activities))
  if (stats.lessons > 0) lines.push(text.grid.lessons(stats.lessons))
  if (stats.courses > 0) lines.push(text.grid.courses(stats.courses))
  if (stats.notes > 0) lines.push(text.grid.notes(stats.notes))
  if (stats.posts > 0) lines.push(text.grid.posts(stats.posts))
  if (stats.packs > 0) lines.push(text.grid.packs(stats.packs))
  return lines
}

/** A cell in words, as the keyboard reads it: the day, its points and what happened. */
export function cellDescription(cell: GridCell, today: string): string {
  const day =
    cell.date === today
      ? `${text.grid.today}, ${dayTitle(cell.date, today)}`
      : dayTitle(cell.date, today)
  const lines = dayBreakdown(cell.stats)
  if (lines.length === 0 && (cell.stats?.points ?? 0) === 0) return `${day}: ${text.grid.nothing}`
  return `${day}: ${text.grid.points(cell.stats?.points ?? 0)}; ${lines.join(', ')}`
}

export interface GridColumn {
  week: number
  /** Seven slots, Sunday first; null after today or before the first visible day. */
  days: (GridCell | null)[]
}

/** The last `weeks` columns of the grid (all of them when it has fewer). */
export function gridColumns(grid: ActivityGrid, weeks: number): GridColumn[] {
  const columns = new Map<number, GridColumn>()
  for (const cell of grid.cells) {
    let column = columns.get(cell.week)
    if (column === undefined) {
      column = { week: cell.week, days: [null, null, null, null, null, null, null] }
      columns.set(cell.week, column)
    }
    column.days[cell.weekday] = cell
  }
  const sorted = [...columns.values()].sort((a, b) => a.week - b.week)
  return sorted.slice(Math.max(0, sorted.length - weeks))
}

/**
 * The month names above the columns: one where a month starts within a week (its first day falls
 * in that column), never closer than three columns to the one before, so short labels never
 * collide.
 */
export function monthLabels(columns: readonly GridColumn[]): { index: number; label: string }[] {
  const labels: { index: number; label: string }[] = []
  let previous = 0
  for (const [index, column] of columns.entries()) {
    const first = column.days.find((day) => day !== null)
    if (first === undefined) continue
    const month = parts(first.date)[1]
    if (month === previous) continue
    previous = month
    const last = labels[labels.length - 1]
    if (last !== undefined && index - last.index < 3) {
      // The first column's partial month gives way to the month that starts right after it.
      if (last.index === 0) labels.pop()
      else continue
    }
    labels.push({ index, label: SHORT_MONTHS[month - 1] ?? '' })
  }
  return labels
}

/** The grid in one sentence: how many days, which month and weekday, the strongest day. */
export function gridSummary(grid: ActivityGrid): string {
  const active = grid.cells.filter((cell) => cell.value > 0)
  const [head] = active
  if (head === undefined) return text.grid.summaryNone
  const byMonth = new Map<string, number>()
  const byWeekday = [0, 0, 0, 0, 0, 0, 0]
  let best: GridCell = head
  for (const cell of active) {
    const key = cell.date.slice(0, 7)
    byMonth.set(key, (byMonth.get(key) ?? 0) + cell.value)
    byWeekday[cell.weekday] = (byWeekday[cell.weekday] ?? 0) + cell.value
    if (cell.value > best.value) best = cell
  }
  let month = ''
  let monthValue = -1
  for (const [key, value] of [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (value > monthValue) {
      month = key
      monthValue = value
    }
  }
  const weekday = byWeekday.indexOf(Math.max(...byWeekday))
  const [year, monthNumber] = parts(`${month}-01`)
  const [endYear] = parts(grid.end)
  const monthName = `${MONTHS[monthNumber - 1] ?? ''}${year === endYear ? '' : ` de ${String(year)}`}`
  return text.grid.summary(
    active.length,
    monthName,
    text.grid.weekdayNames[weekday] ?? '',
    `${longDate(best.date, endYear)} (${text.grid.points(best.stats?.points ?? 0)})`,
  )
}

/** When the badge's latest tier was unlocked; null while locked. */
export function lastUnlock(badge: BadgeState): string | null {
  let last: string | null = null
  for (const tier of badge.tiers) if (tier.unlockedAt !== null) last = tier.unlockedAt
  return last
}

function share(badge: BadgeState): number {
  return badge.progress.target <= 0 ? 0 : badge.progress.value / badge.progress.target
}

/** Unlocked first, the most recent unlock first; then the locked ones closest to unlocking. */
export function sortBadges(badges: readonly BadgeState[]): BadgeState[] {
  return badges
    .map((badge, order) => ({ badge, order, last: lastUnlock(badge) }))
    .sort((a, b) => {
      if (a.last !== null && b.last !== null) {
        if (a.last !== b.last) return a.last < b.last ? 1 : -1
      } else if (a.last !== null) return -1
      else if (b.last !== null) return 1
      else {
        const difference = share(b.badge) - share(a.badge)
        if (difference !== 0) return difference
      }
      return a.order - b.order
    })
    .map(({ badge }) => badge)
}

/** Tiers unlocked of a badge. */
export function tiersReached(badge: BadgeState): number {
  return badge.tiers.filter((tier) => tier.unlockedAt !== null).length
}

/** Up to two initials of a name, for the monogram; '' without a name. */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((word) => /\p{L}|\p{N}/u.test(word))
  const first = words[0]
  if (first === undefined) return ''
  const letter = (word: string) => Array.from(word.replace(/^[^\p{L}\p{N}]+/u, ''))[0] ?? ''
  const last = words.length > 1 ? words[words.length - 1] : undefined
  return (letter(first) + (last === undefined ? '' : letter(last))).toLocaleUpperCase('pt-BR')
}

// ---- the way forward: level, streak, next badges, how points are earned --------------------------

/** Points still missing to reach the next level. */
export function pointsToNext(level: Pick<Level, 'points' | 'next'>): number {
  return Math.max(0, level.next - level.points)
}

export type StreakHint = keyof typeof text.streakHint

/**
 * What to say under the streak: already kept today, keep it by studying today, or start one.
 * `series` is every day with something, oldest first.
 */
export function streakHint(
  current: number,
  series: readonly DayStats[],
  today: string,
): StreakHint {
  const last = series[series.length - 1]
  if (last?.date === today && last.studied) return 'kept'
  return current > 0 ? 'keep' : 'start'
}

/** What to do for a badge to reach `target`, in everyday words. */
export function goalSentence(
  badge: Pick<BadgeState, 'id' | 'description'>,
  target: number,
): string {
  return GOAL_SENTENCES[badge.id]?.(target) ?? badge.description
}

export interface Goal {
  badge: BadgeState
  /** The tier to reach next. */
  tier: BadgeTier
  value: number
  target: number
  missing: number
  /** value / target, 0 to just below 1. */
  ratio: number
  /** What to do, in everyday words. */
  sentence: string
}

/** The badge's next tier to reach and how far along it is; null once every tier is reached. */
export function nextGoal(badge: BadgeState): Goal | null {
  const next = badge.tiers.find((tier) => tier.unlockedAt === null)
  if (next === undefined) return null
  const target = next.threshold
  const value = Math.max(0, Math.min(badge.progress.value, target))
  return {
    badge,
    tier: next.tier,
    value,
    target,
    missing: Math.max(0, target - value),
    ratio: target <= 0 ? 0 : value / target,
    sentence: goalSentence(badge, target),
  }
}

/**
 * The `count` badge tiers closest to being reached: the largest share done first, then the fewest
 * missing, then the catalog's order. Suggests what to do next.
 */
export function nextGoals(badges: readonly BadgeState[], count = 3): Goal[] {
  return badges
    .map((badge, order) => ({ goal: nextGoal(badge), order }))
    .filter((entry): entry is { goal: Goal; order: number } => entry.goal !== null)
    .sort(
      (a, b) => b.goal.ratio - a.goal.ratio || a.goal.missing - b.goal.missing || a.order - b.order,
    )
    .slice(0, Math.max(0, count))
    .map((entry) => entry.goal)
}

/** The points table, as the subset `pointsGuide` reads. */
export interface GuideRules {
  focus: { perMinute: number; maxPerSession: number }
  review: number
  attempt: number
  solved: { easy: number; medium: number; hard: number; unknown: number }
  activity: number
  lesson: number
  course: number
  studied: number
  post: number
}

/** "Como ganhar pontos": one line per way of earning, from the smallest reward to the largest. */
export function pointsGuide(
  rules: GuideRules,
): { rule: PointsRule; label: string; points: string }[] {
  const g = text.guide
  const low = Math.min(rules.solved.easy, rules.solved.unknown)
  return [
    {
      rule: 'focus',
      label: g.focus,
      points: g.focusPoints(rules.focus.perMinute, rules.focus.maxPerSession),
      value: rules.focus.perMinute,
    },
    { rule: 'review', label: g.review, points: g.plus(rules.review), value: rules.review },
    { rule: 'attempt', label: g.attempt, points: g.plus(rules.attempt), value: rules.attempt },
    { rule: 'activity', label: g.activity, points: g.plus(rules.activity), value: rules.activity },
    { rule: 'studied', label: g.studied, points: g.plus(rules.studied), value: rules.studied },
    { rule: 'solved', label: g.solved, points: g.solvedPoints(low, rules.solved.hard), value: low },
    { rule: 'lesson', label: g.lesson, points: g.plus(rules.lesson), value: rules.lesson },
    { rule: 'post', label: g.post, points: g.plus(rules.post), value: rules.post },
    { rule: 'course', label: g.course, points: g.plus(rules.course), value: rules.course },
  ]
    .map((line, order) => ({ ...line, order }))
    .sort((a, b) => a.value - b.value || a.order - b.order)
    .map(({ rule, label, points }) => ({ rule: rule as PointsRule, label, points }))
}

// ---- celebrations -----------------------------------------------------------------------------

/** What this device last saw of the profile: the level and the tiers reached by each badge. */
export interface SeenProfile {
  level: number
  tiers: Record<string, number>
}

export function seenOf(summary: Pick<ProfileSummary, 'level' | 'badges'>): SeenProfile {
  return {
    level: summary.level.level,
    tiers: Object.fromEntries(summary.badges.map((badge) => [badge.id, tiersReached(badge)])),
  }
}

/** A stored value read back: a SeenProfile, or null when it is anything else. */
export function readSeen(value: unknown): SeenProfile | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as { level?: unknown; tiers?: unknown }
  if (
    typeof record.level !== 'number' ||
    typeof record.tiers !== 'object' ||
    record.tiers === null
  ) {
    return null
  }
  const tiers: Record<string, number> = {}
  for (const [id, count] of Object.entries(record.tiers as Record<string, unknown>)) {
    if (typeof count === 'number') tiers[id] = count
  }
  return { level: record.level, tiers }
}

/** The badges with a tier more than `seen` knows of (none when nothing was seen before). */
export function newlyUnlocked(
  seen: SeenProfile | null,
  badges: readonly BadgeState[],
): BadgeState[] {
  if (seen === null) return []
  return badges.filter((badge) => tiersReached(badge) > (seen.tiers[badge.id] ?? 0))
}

/**
 * The status line's words for what changed since `seen`: "Nível 5!", "Conquista: Coruja
 * (bronze)", or both. Null when nothing went up, or when nothing was seen before (the first look
 * is the baseline, not a celebration).
 */
export function celebrationOf(
  seen: SeenProfile | null,
  summary: Pick<ProfileSummary, 'level' | 'badges'>,
): string | null {
  if (seen === null) return null
  const parts: string[] = []
  if (summary.level.level > seen.level) parts.push(text.celebrate.level(summary.level.level))
  const badges = newlyUnlocked(seen, summary.badges)
  const named = badges.map((badge) => ({ name: badge.name, tier: badge.tier ?? 'unico' }) as const)
  if (named.length === 1 && named[0] !== undefined) {
    parts.push(text.celebrate.badge(named[0].name, named[0].tier))
  } else if (named.length > 1) {
    parts.push(
      text.celebrate.badges(
        named.map((badge) => text.celebrate.entry(badge.name, badge.tier)).join(', '),
      ),
    )
  }
  return parts.length === 0 ? null : parts.join(' ')
}
