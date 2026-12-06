import { useId, useState, type ReactNode } from 'react'
import { Button, Meter } from '@/ui'
import type { VaultPath } from '@/platform/types'
import {
  PATTERN_REPORT_MIN_TRIED,
  practiceProblem,
  type PatternReport,
  type PatternStats,
  type PracticePick,
} from '@/vault'
import { problemsStrings } from '@/features/problems/strings'
import type { Measured } from '@/session'

const text = problemsStrings.weak

/** Rows shown before "Ver todos". */
const FIRST_ROWS = 4

function sameLabel(a: string, b: string | null): boolean {
  return b !== null && a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR')
}

/** The pick for the chosen pattern when it has one, else for the weakest pattern that has one. */
function pickFor(
  report: PatternReport,
  pattern: string | null,
): { pick: PracticePick; label: string } | null {
  const chosen = pattern === null ? null : practiceProblem(report, pattern)
  const pick = chosen ?? practiceProblem(report)
  if (pick === null) return null
  const owner = report.patterns.find(
    (item) =>
      item.practice?.path === pick.path && (chosen === null || sameLabel(item.label, pattern)),
  )
  return { pick, label: owner?.label ?? '' }
}

function metaLine(stats: PatternStats): string {
  const parts: string[] = []
  if (stats.tried === 0) parts.push(text.noneTried)
  else parts.push(text.firstTry(stats.firstTry.solved, stats.firstTry.tried))
  if (stats.medianSolveMs !== null) parts.push(text.median(text.minutes(stats.medianSolveMs)))
  parts.push(text.days(stats.daysSincePractice))
  return parts.join(' · ')
}

/**
 * "Pontos fracos" on the Problems screen: each pattern, weakest first, with how much of it is
 * solved, how often at the first attempt, the median time to solve and how long since the last
 * practice. A pattern's name applies the list's pattern filter; "Praticar" opens the problem the
 * report picks. With too few attempts it says so instead of ranking.
 */
export function WeakPoints({
  data,
  pattern,
  onPattern,
  onPractice,
}: {
  data: Measured<PatternReport>
  /** The list's pattern filter. */
  pattern: string | null
  onPattern: (pattern: string | null) => void
  onPractice: (dir: VaultPath) => void
}) {
  const titleId = useId()
  const [all, setAll] = useState(false)

  let body: ReactNode
  let practice: { pick: PracticePick; label: string } | null = null
  if (data.status === 'loading') {
    body = (
      <p className="prob-weak-note" role="status">
        {text.loading}
      </p>
    )
  } else if (data.status === 'error') {
    body = (
      <p className="prob-weak-note" role="alert">
        {text.loadError}
      </p>
    )
  } else {
    const report = data.value
    practice = pickFor(report, pattern)
    if (report.patterns.length === 0) {
      body = <p className="prob-weak-note">{text.noPatterns}</p>
    } else if (!report.ready) {
      body = (
        <p className="prob-weak-note">{text.notReady(report.tried, PATTERN_REPORT_MIN_TRIED)}</p>
      )
    } else {
      const shown = all ? report.patterns : report.patterns.slice(0, FIRST_ROWS)
      body = (
        <>
          <ul className="prob-weak-rows" aria-label={text.list}>
            {shown.map((stats) => (
              <WeakRow
                key={stats.label}
                stats={stats}
                active={sameLabel(stats.label, pattern)}
                onPattern={onPattern}
              />
            ))}
          </ul>
          {report.patterns.length > FIRST_ROWS ? (
            <Button
              size="sm"
              variant="ghost"
              className="prob-weak-more"
              aria-expanded={all}
              onClick={() => {
                setAll((value) => !value)
              }}
            >
              {all ? text.less : text.more(report.patterns.length)}
            </Button>
          ) : null}
        </>
      )
    }
  }

  const practiceDir = practice?.pick.dir ?? null

  return (
    <section className="prob-weak" aria-labelledby={titleId} data-tour="problems-weak">
      <header className="prob-weak-head">
        <div className="prob-weak-heading">
          <h2 id={titleId} className="prob-weak-title">
            {text.title}
          </h2>
          <p className="prob-weak-intro">{text.intro}</p>
        </div>
        {practiceDir === null || practice === null ? null : (
          <Button
            size="sm"
            title={text.practiceTitle(practice.pick.title)}
            onClick={() => {
              onPractice(practiceDir)
            }}
          >
            {text.practice}
          </Button>
        )}
      </header>
      {practice === null ? null : (
        <p className="prob-weak-pick">
          {text.suggestion} <span className="prob-weak-pick-title">{practice.pick.title}</span>
          {practice.label === '' ? null : <> {text.of(practice.label)}</>}
          {' · '}
          {text.reason[practice.pick.reason]}
        </p>
      )}
      {body}
    </section>
  )
}

function WeakRow({
  stats,
  active,
  onPattern,
}: {
  stats: PatternStats
  active: boolean
  onPattern: (pattern: string | null) => void
}) {
  const solved = text.solved(stats.solved, stats.problems)
  return (
    <li className="prob-weak-row" data-active={active || undefined}>
      <button
        type="button"
        className="prob-weak-name"
        aria-pressed={active}
        title={text.filterBy(stats.label)}
        onClick={() => {
          onPattern(active ? null : stats.label)
        }}
      >
        {stats.label}
      </button>
      <span className="prob-weak-meter">
        <Meter
          label={text.solvedMeter(stats.label)}
          value={stats.solved}
          max={stats.problems}
          valueText={solved}
        />
      </span>
      <span className="prob-weak-figure" aria-hidden="true">
        {solved}
      </span>
      <span className="prob-weak-meta">{metaLine(stats)}</span>
    </li>
  )
}
