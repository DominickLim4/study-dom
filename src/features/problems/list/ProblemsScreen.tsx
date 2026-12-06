import { CircleAlert, FileUp, Plus } from 'lucide-react'
import { useMemo, useState, type MouseEvent, type Ref } from 'react'
import { Button, EmptyState, MenuItem, MoreMenu, Spinner } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type { VaultPath } from '@/platform/types'
import { DIFFICULTIES, type Difficulty, type IndexedProblem, type ProblemStatus } from '@/vault'
import {
  NO_FILTERS,
  facets,
  filterProblems,
  hasFilters,
  reconcileFilters,
  type ProblemFilters,
} from '@/features/problems/filters'
import { problemsStrings } from '@/features/problems/strings'
import { DifficultyMark, StatusMark } from '@/features/problems/marks'
import { usePatternReport, useProblemsData, type ProblemsData } from './data'
import { WeakPoints } from './WeakPoints'

const text = problemsStrings
const STATUSES: readonly ProblemStatus[] = ['untried', 'attempted', 'solved']
const date = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' })

export interface ProblemsScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  problemHref: (dir: VaultPath) => string
  /** Opens a problem; `beside` when asked with a modifier (in a pane beside this one). */
  onOpen: (dir: VaultPath, beside: boolean) => void
  onNew: () => void
  /** "Importar pacote": problems (and courses) from a .zip or pasted text. */
  onImport?: () => void
  /** The filters the list opens with (a topic or difficulty chosen elsewhere). */
  initialFilters?: Partial<ProblemFilters>
}

/** Problemas: every problem of the vault, with filters that combine. */
export function ProblemsScreen({
  headingRef,
  problemHref,
  onOpen,
  onNew,
  onImport,
  initialFilters,
}: ProblemsScreenProps) {
  const { data, refresh } = useProblemsData()
  const report = usePatternReport()
  const [chosen, setFilters] = useState<ProblemFilters>(() => ({
    ...NO_FILTERS,
    ...initialFilters,
  }))
  const problems = data.status === 'ready' ? data.problems : null
  const available = useMemo(() => facets(problems ?? []), [problems])
  const filters = problems === null ? chosen : reconcileFilters(chosen, available)
  const shown = useMemo(
    () => (problems === null ? [] : filterProblems(problems, filters)),
    [problems, filters],
  )
  const entering = useEntrance(problems !== null)

  return (
    <div className="prob-list">
      <header className="prob-list-head">
        <div className="prob-list-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          {problems === null ? null : (
            <p className="prob-list-count" aria-live="polite">
              {text.count(shown.length, problems.length)}
            </p>
          )}
        </div>
        <div className="prob-list-actions">
          <Button variant="primary" icon={<Plus />} data-tour="problems-new" onClick={onNew}>
            {text.newProblem}
          </Button>
          {onImport === undefined ? null : (
            <MoreMenu label={text.more} data-tour="problems-more">
              <MenuItem icon={<FileUp aria-hidden="true" />} onSelect={onImport}>
                {text.importPackage}
              </MenuItem>
            </MoreMenu>
          )}
        </div>
      </header>

      {problems !== null && problems.length > 0 ? (
        <WeakPoints
          data={report}
          pattern={filters.pattern}
          onPattern={(pattern) => {
            // The filter's choices are spelled as the list's facets: the same label, case aside.
            const key = pattern?.toLocaleLowerCase('pt-BR')
            const facet = available.patterns.find(
              (item) => item.label.toLocaleLowerCase('pt-BR') === key,
            )
            setFilters({ ...filters, pattern: facet?.label ?? pattern })
          }}
          onPractice={(dir) => {
            onOpen(dir, false)
          }}
        />
      ) : null}

      {problems !== null && problems.length > 0 ? (
        <Filters
          filters={filters}
          topics={available.topics.map((facet) => facet.label)}
          patterns={available.patterns.map((facet) => facet.label)}
          onChange={setFilters}
        />
      ) : null}

      <div className="prob-list-body" data-tour="problems-list">
        {problems === null ? (
          <DataState data={data} refresh={refresh} />
        ) : problems.length === 0 ? (
          <EmptyState
            action={
              <Button icon={<Plus />} onClick={onNew}>
                {text.newProblem}
              </Button>
            }
          >
            {text.empty}
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState
            action={
              <Button
                onClick={() => {
                  setFilters(NO_FILTERS)
                }}
              >
                {text.clearFilters}
              </Button>
            }
          >
            {text.filteredEmpty}
          </EmptyState>
        ) : (
          <ul
            className="prob-rows"
            aria-label={text.title}
            data-stagger={entering ? '' : undefined}
          >
            {shown.map((problem) => (
              <ProblemRow
                key={problem.path}
                problem={problem}
                href={problemHref(problem.dir)}
                onOpen={onOpen}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function DataState({ data, refresh }: { data: ProblemsData; refresh: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="prob-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={refresh}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="prob-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

function Select<T extends string>({
  label,
  value,
  any,
  options,
  onChange,
}: {
  label: string
  value: T | null
  any: string
  options: readonly { value: T; label: string }[]
  onChange: (value: T | null) => void
}) {
  return (
    <label className="prob-filter" data-active={value !== null || undefined}>
      <span className="ui-visually-hidden">{label}</span>
      <select
        className="prob-select"
        value={value ?? ''}
        onChange={(event) => {
          const next = options.find((option) => option.value === event.target.value)
          onChange(next?.value ?? null)
        }}
      >
        <option value="">{any}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Filters({
  filters,
  topics,
  patterns,
  onChange,
}: {
  filters: ProblemFilters
  topics: string[]
  patterns: string[]
  onChange: (filters: ProblemFilters) => void
}) {
  const difficulties: { value: Difficulty | 'none'; label: string }[] = [
    ...DIFFICULTIES.map((value) => ({ value, label: text.difficulty[value] })),
    { value: 'none', label: text.filters.noDifficulty },
  ]
  return (
    <div
      className="prob-filters"
      role="group"
      aria-label={text.filters.label}
      data-tour="problems-filters"
    >
      <Select
        label={text.filters.topic}
        value={filters.topic}
        any={text.filters.anyTopic}
        options={topics.map((value) => ({ value, label: value }))}
        onChange={(topic) => {
          onChange({ ...filters, topic })
        }}
      />
      <Select
        label={text.filters.pattern}
        value={filters.pattern}
        any={text.filters.anyPattern}
        options={patterns.map((value) => ({ value, label: value }))}
        onChange={(pattern) => {
          onChange({ ...filters, pattern })
        }}
      />
      <Select
        label={text.filters.difficulty}
        value={filters.difficulty}
        any={text.filters.anyDifficulty}
        options={difficulties}
        onChange={(difficulty) => {
          onChange({ ...filters, difficulty })
        }}
      />
      <Select
        label={text.filters.status}
        value={filters.status}
        any={text.filters.anyStatus}
        options={STATUSES.map((value) => ({ value, label: text.status[value] }))}
        onChange={(status) => {
          onChange({ ...filters, status })
        }}
      />
      {hasFilters(filters) ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            onChange(NO_FILTERS)
          }}
        >
          {text.clearFilters}
        </Button>
      ) : null}
    </div>
  )
}

function progressLine(problem: IndexedProblem): string {
  if (problem.status === 'untried') return text.status.untried
  const parts: string[] = [text.status[problem.status]]
  if (problem.lastAttemptAt !== undefined) {
    parts.push(text.lastAttempt(date.format(new Date(problem.lastAttemptAt))))
  }
  if (problem.status === 'attempted' && problem.best !== undefined) {
    parts.push(text.best(problem.best.passed, problem.best.total))
  }
  return parts.join(' · ')
}

function ProblemRow({
  problem,
  href,
  onOpen,
}: {
  problem: IndexedProblem
  href: string
  onOpen: (dir: VaultPath, beside: boolean) => void
}) {
  const labels = [...problem.topics, ...problem.patterns]
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.altKey) return
    event.preventDefault()
    onOpen(problem.dir, event.metaKey || event.ctrlKey || event.shiftKey)
  }
  return (
    <li className="prob-row" data-status={problem.status}>
      <a className="prob-row-link ui-lift" href={href} onClick={onClick}>
        <StatusMark status={problem.status} />
        <span className="prob-row-main">
          <span className="prob-row-title">{problem.title}</span>
          <span className="prob-row-meta">
            {problem.difficulty === undefined ? null : (
              <DifficultyMark difficulty={problem.difficulty} />
            )}
            {labels.length === 0 ? null : (
              <span className="prob-row-labels">
                {problem.topics.join(', ')}
                {problem.topics.length > 0 && problem.patterns.length > 0 ? ' · ' : null}
                {problem.patterns.length === 0 ? null : (
                  <span className="prob-row-patterns">{problem.patterns.join(', ')}</span>
                )}
              </span>
            )}
            {problem.issues.length === 0 ? null : (
              <span className="prob-row-issue" title={problem.issues.map(text.issue).join('; ')}>
                <CircleAlert aria-hidden="true" />
                <span className="ui-visually-hidden">{text.issueMark}: </span>
                {text.issue(problem.issues[0] ?? { field: 'file', message: '' })}
              </span>
            )}
          </span>
        </span>
        <span className="prob-row-progress">{progressLine(problem)}</span>
      </a>
    </li>
  )
}
