import { Play, RotateCcw, Square } from 'lucide-react'
import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react'
import { RUN_LIMITS, run, type CaseResult, type RunResult } from '@/runner'
import { Button, Spinner } from '@/ui'
import type { ExerciseActivity } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import type { RecordAnswer } from './ActivityBlock'
import { InlineText } from './InlineText'
import {
  callText,
  exerciseCases,
  exerciseCodeKey,
  exerciseEvent,
  passedAll,
  starterCode,
} from './logic'

const CodeEditor = lazy(() => import('./CodeEditor'))
const text = coursesStrings.activity
const SAVE_DELAY_MS = 300

type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; python: boolean }
  | { kind: 'done'; result: RunResult; stale: boolean }

function returnedText(result: CaseResult): string {
  if (result.returned === undefined) return '—'
  return result.returned.kind === 'json'
    ? JSON.stringify(result.returned.value)
    : result.returned.text
}

function headline(
  result: RunResult,
  entry: string,
): { tone: 'positive' | 'negative' | 'neutral'; text: string; detail?: string } {
  const error =
    result.error === undefined
      ? undefined
      : `${result.error.name}: ${result.error.message}${result.error.line === undefined ? '' : ` (${text.line(result.error.line)})`}`
  switch (result.outcome) {
    case 'completed':
      return passedAll(result)
        ? { tone: 'positive', text: text.passedAll(result.total) }
        : { tone: 'negative', text: text.passedSome(result.passed, result.total) }
    case 'syntax-error':
      return {
        tone: 'negative',
        text: text.syntaxError,
        ...(error === undefined ? {} : { detail: error }),
      }
    case 'entry-not-found':
      return { tone: 'negative', text: text.entryNotFound(entry) }
    case 'timeout':
      return {
        tone: 'negative',
        text: text.timeout(Math.round(RUN_LIMITS.defaultTimeoutMs / 1000)),
      }
    case 'cancelled':
      return { tone: 'neutral', text: text.cancelled }
    case 'crashed':
      return {
        tone: 'negative',
        text: text.crashed,
        ...(error === undefined ? {} : { detail: error }),
      }
  }
}

function CaseRow({
  exercise,
  result,
  index,
}: {
  exercise: ExerciseActivity
  result: CaseResult
  index: number
}) {
  const item = exercise.cases[index]
  return (
    <li className="crs-case" data-status={result.status}>
      <p className="crs-case-head">
        <span className="crs-dot" aria-hidden="true" />
        <span className="crs-case-name">{item?.name ?? text.case(index + 1)}</span>
        <span className="crs-case-status">{text.caseStatus[result.status]}</span>
      </p>
      {result.status === 'failed' || result.status === 'error' ? (
        <dl className="crs-case-diff">
          {item === undefined ? null : (
            <>
              <dt>{text.call}</dt>
              <dd>
                <code>{callText(exercise.entry, item.args)}</code>
              </dd>
            </>
          )}
          <dt>{text.expected}</dt>
          <dd>
            <code>{JSON.stringify(result.expected)}</code>
          </dd>
          {result.status === 'failed' ? (
            <>
              <dt>{text.returned}</dt>
              <dd>
                <code>{returnedText(result)}</code>
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {result.error === undefined ? null : (
        <p className="crs-case-error">
          {result.error.name}: {result.error.message}
        </p>
      )}
      {result.output === '' ? null : (
        <pre className="crs-case-output" aria-label={text.output}>
          {result.output}
        </pre>
      )}
    </li>
  )
}

/**
 * An exercise: its prompt, a small code editor with the starter, "Executar" in the isolated
 * runner with the block's cases, and the result of each case. A run that passes every case is
 * recorded. The code typed is kept on this device, never in the lesson.
 */
export function ExerciseActivityView({
  exercise,
  record,
  services,
}: {
  exercise: ExerciseActivity
  record: RecordAnswer
  services: CoursesServices
}) {
  const id = useId()
  const key = exerciseCodeKey(services.vaultId, exercise.id)
  const { local } = services
  const [code, setCode] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<RunState>({ kind: 'idle' })
  const latest = useRef('')
  const controller = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // The code kept on the device, or the starter.
  useEffect(() => {
    let alive = true
    local.get<unknown>(key).then(
      (stored) => {
        if (!alive) return
        const initial = typeof stored === 'string' ? stored : starterCode(exercise)
        latest.current = initial
        setCode(initial)
      },
      () => {
        if (!alive) return
        latest.current = starterCode(exercise)
        setCode(latest.current)
      },
    )
    return () => {
      alive = false
    }
  }, [exercise, key, local])

  const save = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    local.set(key, latest.current).catch(() => undefined)
  }, [key, local])

  // Typing waits a moment before it is kept; leaving keeps what is left.
  useEffect(
    () => () => {
      if (timer.current !== null) save()
      controller.current?.abort()
    },
    [save],
  )

  const onChange = useCallback(
    (next: string) => {
      latest.current = next
      setState((current) => (current.kind === 'done' ? { ...current, stale: true } : current))
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(save, SAVE_DELAY_MS)
    },
    [save],
  )

  const execute = useCallback(async () => {
    if (controller.current !== null) return
    const abort = new AbortController()
    controller.current = abort
    setState({ kind: 'running', python: false })
    let result: RunResult
    const cases = exerciseCases(exercise)
    try {
      result = await run(
        {
          lang: exercise.lang,
          code: latest.current,
          entry: exercise.entry,
          cases,
          timeoutMs: RUN_LIMITS.defaultTimeoutMs,
        },
        {
          signal: abort.signal,
          onProgress: (event) => {
            if (event.type === 'loading-python') setState({ kind: 'running', python: true })
            else if (event.type === 'started') setState({ kind: 'running', python: false })
          },
        },
      )
    } catch (error) {
      result = {
        outcome: 'crashed',
        cases: [],
        passed: 0,
        total: cases.length,
        durationMs: 0,
        error: { name: 'Error', message: error instanceof Error ? error.message : String(error) },
      }
    } finally {
      controller.current = null
    }
    setState({ kind: 'done', result, stale: false })
    const event = exerciseEvent(exercise, result, undefined)
    if (event !== null) void record(event)
  }, [exercise, record])

  const reset = () => {
    const starter = starterCode(exercise)
    latest.current = starter
    setCode(starter)
    setRevision((value) => value + 1)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    local.delete(key).catch(() => undefined)
  }

  const running = state.kind === 'running'
  const langName = text.langs[exercise.lang] ?? exercise.lang
  const summary = state.kind === 'done' ? headline(state.result, exercise.entry) : null

  return (
    <section className="crs-act" data-kind="exercise" aria-labelledby={`${id}-prompt`}>
      <p className="crs-act-kind">
        {text.kind.exercise} · {langName}
      </p>
      <p className="crs-act-question" id={`${id}-prompt`}>
        <InlineText text={exercise.prompt} />
      </p>
      <div className="crs-editor-frame">
        {code === null ? (
          <p className="crs-quiet crs-editor-wait">
            <Spinner size={12} label={null} /> {text.loadingEditor}
          </p>
        ) : (
          <Suspense
            fallback={
              <p className="crs-quiet crs-editor-wait">
                <Spinner size={12} label={null} /> {text.loadingEditor}
              </p>
            }
          >
            <CodeEditor
              value={code}
              revision={revision}
              lang={exercise.lang}
              label={text.editor(langName)}
              lineNumbers={false}
              onChange={onChange}
              onRun={() => {
                void execute()
              }}
            />
          </Suspense>
        )}
      </div>
      <div className="crs-act-actions">
        {running ? (
          <Button
            size="sm"
            icon={<Square />}
            onClick={() => {
              controller.current?.abort()
            }}
          >
            {text.stop}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="primary"
            icon={<Play />}
            disabled={code === null}
            aria-keyshortcuts={services.runShortcut.aria}
            title={services.runShortcut.label}
            onClick={() => {
              void execute()
            }}
          >
            {text.run}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          icon={<RotateCcw />}
          disabled={running || code === null}
          onClick={reset}
        >
          {text.reset}
        </Button>
      </div>
      <div aria-live="polite">
        {running ? (
          <p className="crs-quiet crs-run-status" role="status">
            <Spinner size={12} label={null} /> {state.python ? text.loadingPython : text.running}
          </p>
        ) : null}
        {state.kind === 'done' && summary !== null ? (
          <div
            className="crs-act-result"
            data-tone={summary.tone}
            data-outcome={state.result.outcome}
          >
            <p className="crs-act-verdict">
              <span className="crs-dot" aria-hidden="true" />
              {summary.text}
            </p>
            {summary.detail === undefined ? null : (
              <p className="crs-case-error">{summary.detail}</p>
            )}
            {state.stale ? <p className="crs-quiet">{coursesStrings.activity.staleRun}</p> : null}
            {state.result.outcome === 'syntax-error' ||
            state.result.outcome === 'entry-not-found' ? null : (
              <ol className="crs-cases">
                {state.result.cases.map((result, index) => (
                  <CaseRow key={result.id} exercise={exercise} result={result} index={index} />
                ))}
              </ol>
            )}
          </div>
        ) : null}
      </div>
    </section>
  )
}
