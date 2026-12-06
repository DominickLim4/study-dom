import type { VaultPath } from '@/platform/types'
import type { Difficulty } from './problems'
import type { LogEvent } from './log/events'
import { dayOf } from './review-format'

// Weak points by pattern: for each `patterns` label of the problems' frontmatter, what the event
// log says about practicing it, and the problem to practice next. A pure function of the index's
// problems and the merged log: nothing is stored, and the same input always gives the same report.
// Safe for page code (no YAML, no FSRS).

/** Problems with a pattern that must have been tried before the report says anything. */
export const PATTERN_REPORT_MIN_TRIED = 3

/** What the report needs of a problem: a subset of the index's IndexedProblem. */
export interface PatternProblem {
  path: VaultPath
  dir: VaultPath
  title: string
  /** Without one, attempts cannot be recorded: such a problem is counted, never picked. */
  id?: string
  patterns: readonly string[]
  difficulty?: Difficulty
}

/**
 * The problem to practice for a pattern, and why it was picked:
 * - unsolved: tried and never solved;
 * - untried: never tried;
 * - review: solved, picked to keep it fresh.
 */
export interface PracticePick {
  path: VaultPath
  dir: VaultPath
  title: string
  reason: 'unsolved' | 'untried' | 'review'
}

export interface PatternStats {
  /** The label as first written (problems in path order); patterns are compared without case. */
  label: string
  /** Problems that have the pattern. */
  problems: number
  /** Of those, the ones with at least one attempt. */
  tried: number
  /** Of those, the ones with some attempt that passed every case of a non-empty set. */
  solved: number
  /** Tried problems whose first attempt passed every case, out of the tried ones. */
  firstTry: { solved: number; tried: number }
  /**
   * Median over the solved problems of the time to solve one: the recorded time of every attempt
   * up to and including its first solved one, in milliseconds. null when none was solved.
   */
  medianSolveMs: number | null
  /** The latest attempt at a problem of the pattern (ISO UTC); null when there is none. */
  lastPracticeAt: string | null
  /** Calendar days from that attempt's day to today, in the report's time zone; null for none. */
  daysSincePractice: number | null
  practice: PracticePick | null
}

export interface PatternReport {
  /** Weakest first (see compareWeakness). */
  patterns: PatternStats[]
  /** Problems with at least one pattern that were tried. */
  tried: number
  /** True once `tried` reaches PATTERN_REPORT_MIN_TRIED: before that the order means little. */
  ready: boolean
}

interface ProblemFacts {
  attempts: number
  firstSolved: boolean
  solved: boolean
  /** Recorded time of the attempts so far, up to the first solved one. */
  spentMs: number
  /** `spentMs` when the first solved attempt ended it; null while unsolved. */
  solveMs: number | null
  lastAt: string | null
}

const NO_FACTS: ProblemFacts = {
  attempts: 0,
  firstSolved: false,
  solved: false,
  spentMs: 0,
  solveMs: null,
  lastAt: null,
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function patternKey(label: string): string {
  return label.normalize('NFC').toLocaleLowerCase('pt-BR')
}

/** The facts of every problem id with attempts, from events deduplicated and in log order. */
function factsById(events: readonly LogEvent[]): Map<string, ProblemFacts> {
  const result = new Map<string, ProblemFacts>()
  for (const event of events) {
    if (event.type !== 'attempt') continue
    const before = result.get(event.problem) ?? NO_FACTS
    const passed = event.total > 0 && event.passed === event.total
    // Once solved, more practice does not change the time it took.
    const spentMs = before.solved ? before.spentMs : before.spentMs + event.durationMs
    result.set(event.problem, {
      attempts: before.attempts + 1,
      firstSolved: before.attempts === 0 ? passed : before.firstSolved,
      solved: before.solved || passed,
      spentMs,
      solveMs: before.solved ? before.solveMs : passed ? spentMs : null,
      lastAt: event.at,
    })
  }
  return result
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const high = sorted[middle] ?? 0
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] ?? 0) + high) / 2
}

function daysBetween(from: string, to: string): number {
  const time = (date: string) => {
    const [year, month, day] = date.split('-').map(Number)
    return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)
  }
  return Math.round((time(to) - time(from)) / 86_400_000)
}

const DIFFICULTY_ORDER: Record<Difficulty | 'none', number> = {
  easy: 0,
  medium: 1,
  hard: 2,
  none: 3,
}

interface Candidate {
  problem: PatternProblem
  facts: ProblemFacts
}

const byTitle = (a: Candidate, b: Candidate) =>
  collator.compare(a.problem.title, b.problem.title) ||
  collator.compare(a.problem.path, b.problem.path)

const oldestFirst = (a: Candidate, b: Candidate) =>
  (a.facts.lastAt ?? '').localeCompare(b.facts.lastAt ?? '') || byTitle(a, b)

/**
 * The problem to practice among a pattern's problems that have an id, by this rule:
 * 1. tried and never solved, the one whose last attempt is oldest (it has waited longest);
 * 2. else never tried, the easiest first (easy, medium, hard, then without a difficulty);
 * 3. else solved: those that took more than one attempt before those solved at the first, and in
 *    each group the one practiced longest ago.
 */
function pickPractice(candidates: readonly Candidate[]): PracticePick | null {
  const usable = candidates.filter((candidate) => candidate.problem.id !== undefined)
  const pick = (candidate: Candidate | undefined, reason: PracticePick['reason']) =>
    candidate === undefined
      ? null
      : {
          path: candidate.problem.path,
          dir: candidate.problem.dir,
          title: candidate.problem.title,
          reason,
        }
  const unsolved = usable
    .filter((candidate) => candidate.facts.attempts > 0 && !candidate.facts.solved)
    .sort(oldestFirst)
  if (unsolved.length > 0) return pick(unsolved[0], 'unsolved')
  const untried = usable
    .filter((candidate) => candidate.facts.attempts === 0)
    .sort(
      (a, b) =>
        DIFFICULTY_ORDER[a.problem.difficulty ?? 'none'] -
          DIFFICULTY_ORDER[b.problem.difficulty ?? 'none'] || byTitle(a, b),
    )
  if (untried.length > 0) return pick(untried[0], 'untried')
  const solved = usable
    .filter((candidate) => candidate.facts.solved)
    .sort((a, b) => Number(a.facts.firstSolved) - Number(b.facts.firstSolved) || oldestFirst(a, b))
  return pick(solved[0], 'review')
}

function share(part: number, whole: number): number {
  return whole === 0 ? 1 : part / whole
}

/**
 * The order of "weakest first", one rule after the other until two patterns differ:
 * 1. patterns with a tried problem before patterns never tried (no evidence is not weakness);
 * 2. the smaller share of tried problems solved;
 * 3. the smaller share of tried problems solved at the first attempt;
 * 4. the longer time since the last practice;
 * 5. the label, alphabetically.
 */
export function compareWeakness(a: PatternStats, b: PatternStats): number {
  if ((a.tried === 0) !== (b.tried === 0)) return a.tried === 0 ? 1 : -1
  return (
    share(a.solved, a.tried) - share(b.solved, b.tried) ||
    share(a.firstTry.solved, a.firstTry.tried) - share(b.firstTry.solved, b.firstTry.tried) ||
    (b.daysSincePractice ?? 0) - (a.daysSincePractice ?? 0) ||
    collator.compare(a.label, b.label)
  )
}

/**
 * The weak points of each pattern of `problems` (as the index lists them) from `events` (the
 * merged log: deduplicated, in `(at, id)` order). Problems sharing an id share their attempts, as
 * in the index. Days are calendar days in `timeZone` (an IANA name), or the local ones.
 */
export function patternReport(
  problems: readonly PatternProblem[],
  events: readonly LogEvent[],
  now: Date,
  options: { timeZone?: string } = {},
): PatternReport {
  const facts = factsById(events)
  const today = dayOf(now, options.timeZone)
  const groups = new Map<string, { label: string; members: Candidate[] }>()
  let tried = 0
  for (const problem of [...problems].sort((a, b) => collator.compare(a.path, b.path))) {
    const own = (problem.id === undefined ? undefined : facts.get(problem.id)) ?? NO_FACTS
    const seen = new Set<string>()
    for (const label of problem.patterns) {
      const key = patternKey(label)
      if (key.trim() === '' || seen.has(key)) continue
      seen.add(key)
      const group = groups.get(key) ?? { label, members: [] }
      group.members.push({ problem, facts: own })
      groups.set(key, group)
    }
    if (seen.size > 0 && own.attempts > 0) tried++
  }
  const patterns: PatternStats[] = []
  for (const { label, members } of groups.values()) {
    const triedMembers = members.filter((member) => member.facts.attempts > 0)
    const solvedMembers = members.filter((member) => member.facts.solved)
    const lastAt = triedMembers.reduce<string | null>(
      (latest, member) =>
        member.facts.lastAt !== null && (latest === null || member.facts.lastAt > latest)
          ? member.facts.lastAt
          : latest,
      null,
    )
    patterns.push({
      label,
      problems: members.length,
      tried: triedMembers.length,
      solved: solvedMembers.length,
      firstTry: {
        solved: triedMembers.filter((member) => member.facts.firstSolved).length,
        tried: triedMembers.length,
      },
      medianSolveMs: median(solvedMembers.flatMap((member) => member.facts.solveMs ?? [])),
      lastPracticeAt: lastAt,
      daysSincePractice:
        lastAt === null
          ? null
          : Math.max(0, daysBetween(dayOf(new Date(lastAt), options.timeZone), today)),
      practice: pickPractice(members),
    })
  }
  patterns.sort(compareWeakness)
  return { patterns, tried, ready: tried >= PATTERN_REPORT_MIN_TRIED }
}

/**
 * The problem to practice for `pattern` (compared without case), or, without one, for the weakest
 * pattern that has a problem to pick. null when there is none.
 */
export function practiceProblem(report: PatternReport, pattern?: string): PracticePick | null {
  if (pattern !== undefined) {
    const key = patternKey(pattern)
    return report.patterns.find((item) => patternKey(item.label) === key)?.practice ?? null
  }
  return report.patterns.find((item) => item.practice !== null)?.practice ?? null
}
