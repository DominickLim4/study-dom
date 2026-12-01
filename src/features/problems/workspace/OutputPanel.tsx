import { Spinner } from '@/ui'
import type { CaseResult, CodeError, Returned, RunResult } from '@/runner'
import { problemsStrings } from '@/features/problems/strings'

const text = problemsStrings.run
const ms = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const megabytes = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export type PythonLoad =
  { phase: 'download'; loaded: number; total: number | null } | { phase: 'start' }

export type RunView =
  | { kind: 'idle' }
  | { kind: 'running'; python: PythonLoad | null; done: number; total: number }
  | {
      kind: 'done'
      result: RunResult
      entry: string
      timeoutMs: number
      /** The code or the cases changed since this run. */
      stale: boolean
    }

function mb(bytes: number): string {
  return `${megabytes.format(bytes / (1024 * 1024))} MB`
}

function returnedText(returned: Returned | undefined): string {
  if (returned === undefined) return '—'
  return returned.kind === 'json' ? JSON.stringify(returned.value) : returned.text
}

function errorLine(error: CodeError): string {
  const head = error.message === '' ? error.name : `${error.name}: ${error.message}`
  return error.line === undefined ? head : `${head} (${text.line(error.line)})`
}

function PythonLoading({ load }: { load: PythonLoad }) {
  const label =
    load.phase === 'start'
      ? text.startingPython
      : text.loadingPythonBytes(mb(load.loaded), load.total === null ? null : mb(load.total))
  return (
    <div className="prob-run-loading" role="status">
      <p>
        <Spinner size={14} label={null} />
        {text.loadingPython}
      </p>
      <p className="prob-quiet-text">{label}</p>
      {load.phase === 'download' && load.total !== null && load.total > 0 ? (
        <progress
          className="prob-progress"
          value={load.loaded}
          max={load.total}
          aria-label={label}
        />
      ) : null}
    </div>
  )
}

function Summary({ view }: { view: Extract<RunView, { kind: 'done' }> }) {
  const { result, entry, timeoutMs } = view
  const time = text.durationTotal(ms.format(result.durationMs))
  let tone: 'positive' | 'negative' | 'neutral' = 'neutral'
  let headline: string
  let detail: string | null = null
  switch (result.outcome) {
    case 'completed':
      tone = result.total > 0 && result.passed === result.total ? 'positive' : 'negative'
      headline =
        tone === 'positive'
          ? text.allPassed(result.total)
          : text.summary(result.passed, result.total)
      break
    case 'syntax-error':
      tone = 'negative'
      headline = text.syntaxError
      detail = result.error === undefined ? null : errorLine(result.error)
      break
    case 'entry-not-found':
      tone = 'negative'
      headline = text.entryNotFound(entry)
      break
    case 'timeout':
      tone = 'negative'
      headline = text.timeout(Math.round(timeoutMs / 1000))
      detail = text.summary(result.passed, result.total)
      break
    case 'cancelled':
      headline = text.cancelled
      detail = text.summary(result.passed, result.total)
      break
    case 'crashed':
      tone = 'negative'
      headline = text.crashed
      detail = result.error === undefined ? null : errorLine(result.error)
      break
  }
  return (
    <div className="prob-run-summary" data-tone={tone} data-outcome={result.outcome}>
      <p className="prob-run-headline">
        <span className="prob-run-dot" aria-hidden="true" />
        {headline}
        <span className="prob-run-time">{time}</span>
      </p>
      {detail === null ? null : <p className="prob-run-detail">{detail}</p>}
      {view.stale ? <p className="prob-quiet-text">{text.stale}</p> : null}
    </div>
  )
}

function CaseRow({ result, label }: { result: CaseResult; label: string }) {
  return (
    <li className="prob-result" data-status={result.status}>
      <p className="prob-result-head">
        <span className="prob-result-mark" aria-hidden="true" />
        <span className="prob-result-name">{label}</span>
        <span className="prob-result-status">{text.caseStatus[result.status]}</span>
        {result.durationMs === undefined ? null : (
          <span className="prob-result-time">
            {result.durationMs < 1 ? text.underOneMs : text.duration(ms.format(result.durationMs))}
          </span>
        )}
      </p>
      {result.status === 'failed' ? (
        <dl className="prob-result-diff">
          <dt>{text.expected}</dt>
          <dd>
            <code>{JSON.stringify(result.expected)}</code>
          </dd>
          <dt>{text.returned}</dt>
          <dd>
            <code>{returnedText(result.returned)}</code>
          </dd>
        </dl>
      ) : null}
      {result.error === undefined ? null : (
        <div className="prob-result-error">
          <p>{errorLine(result.error)}</p>
          {result.error.trace === undefined ? null : (
            <pre className="prob-console">{result.error.trace}</pre>
          )}
        </div>
      )}
      {result.output === '' ? null : (
        <div className="prob-result-output">
          <p className="prob-result-label">
            {text.output}
            {result.outputTruncated ? ` ${text.truncated}` : ''}
          </p>
          <pre className="prob-console">{result.output}</pre>
        </div>
      )}
    </li>
  )
}

/** The result of the last run: a summary, then each case with what it returned and printed. */
export function OutputPanel({
  view,
  labelOf,
}: {
  view: RunView
  labelOf: (id: string, index: number) => string
}) {
  return (
    <section className="prob-area prob-output" aria-labelledby="prob-output-title">
      <header className="prob-area-head">
        <h2 id="prob-output-title">{problemsStrings.workspace.tabs.output}</h2>
        {view.kind === 'running' && view.python === null ? (
          <span className="prob-area-meta" role="status">
            <Spinner size={12} label={null} /> {text.running}
          </span>
        ) : null}
      </header>
      <div className="prob-area-body" aria-live="polite">
        {view.kind === 'idle' ? <p className="prob-quiet-text">{text.idle}</p> : null}
        {view.kind === 'running' && view.python !== null ? (
          <PythonLoading load={view.python} />
        ) : null}
        {view.kind === 'done' ? (
          <>
            <Summary view={view} />
            {view.result.outcome === 'syntax-error' ||
            view.result.outcome === 'entry-not-found' ? null : (
              <ol className="prob-results">
                {view.result.cases.map((result, index) => (
                  <CaseRow key={result.id} result={result} label={labelOf(result.id, index)} />
                ))}
              </ol>
            )}
          </>
        ) : null}
      </div>
    </section>
  )
}
