import { Eraser, Play, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RUN_LIMITS, runScript, type RunLang, type ScriptResult } from '@/runner'
import { notesStrings } from '@/features/notes/strings'
import { FENCED_RENDER_ATTRIBUTE } from './fenced'

// "Executar" on an ordinary code block: the block's text runs once in the isolated runner and its
// output shows under the block. The output is view state of this page: never written to the note,
// and running changes nothing in the document.

const text = notesStrings.editor.run

const LANGS: Record<string, RunLang> = {
  js: 'js',
  javascript: 'js',
  ts: 'ts',
  typescript: 'ts',
  py: 'py',
  python: 'py',
}

/** The runner language of a fence's language name, or null when blocks of it do not run. */
export function runnableLang(language: string | null): RunLang | null {
  if (language === null) return null
  return Object.hasOwn(LANGS, language.toLowerCase())
    ? (LANGS[language.toLowerCase()] ?? null)
    : null
}

export type ScriptView =
  | { kind: 'idle' }
  | { kind: 'running'; python: { loaded: number; total: number | null } | 'start' | null }
  | { kind: 'done'; result: ScriptResult }

/** Python is loaded once per page; the first run says so while it downloads. */
let pythonReady = false

export function useScriptRun(lang: RunLang | null, code: () => string) {
  const [view, setView] = useState<ScriptView>({ kind: 'idle' })
  const controller = useRef<AbortController | null>(null)

  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [],
  )

  const run = useCallback(async () => {
    if (lang === null || controller.current !== null) return
    const abort = new AbortController()
    controller.current = abort
    setView({ kind: 'running', python: lang === 'py' && !pythonReady ? 'start' : null })
    let result: ScriptResult
    try {
      result = await runScript(
        { lang, code: code(), timeoutMs: RUN_LIMITS.defaultTimeoutMs },
        {
          signal: abort.signal,
          onProgress: (event) => {
            if (event.type === 'loading-python') {
              setView({
                kind: 'running',
                python:
                  event.phase === 'download'
                    ? { loaded: event.loaded, total: event.total }
                    : 'start',
              })
            } else setView({ kind: 'running', python: null })
          },
        },
      )
    } catch (error) {
      result = {
        outcome: 'crashed',
        output: [],
        outputTruncated: false,
        durationMs: 0,
        error: { name: 'Error', message: error instanceof Error ? error.message : String(error) },
      }
    } finally {
      controller.current = null
    }
    if (lang === 'py' && result.outcome !== 'crashed') pythonReady = true
    setView({ kind: 'done', result })
  }, [code, lang])

  const stop = useCallback(() => {
    controller.current?.abort()
  }, [])
  const clear = useCallback(() => {
    setView({ kind: 'idle' })
  }, [])
  return { view, run, stop, clear }
}

const ms = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const mb = (bytes: number) =>
  `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`

/** The controls in the block's bar: Executar, or Parar while it runs. */
export function RunButton({
  view,
  onRun,
  onStop,
}: {
  view: ScriptView
  onRun: () => void
  onStop: () => void
}) {
  const running = view.kind === 'running'
  return (
    <button
      type="button"
      className="note-code-run"
      data-running={running || undefined}
      onClick={running ? onStop : onRun}
    >
      {running ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
      <span>{running ? text.stop : text.run}</span>
    </button>
  )
}

function headline(result: ScriptResult): {
  tone: 'positive' | 'negative' | 'neutral'
  label: string
} {
  switch (result.outcome) {
    case 'completed':
      return { tone: 'neutral', label: text.completed(ms.format(result.durationMs)) }
    case 'error':
      return { tone: 'negative', label: text.error }
    case 'syntax-error':
      return { tone: 'negative', label: text.syntaxError }
    case 'timeout':
      return {
        tone: 'negative',
        label: text.timeout(Math.round(RUN_LIMITS.defaultTimeoutMs / 1000)),
      }
    case 'cancelled':
      return { tone: 'neutral', label: text.cancelled }
    case 'crashed':
      return { tone: 'negative', label: text.crashed }
  }
}

/** The output under the block, while running and after; nothing when idle. */
export function ScriptOutput({ view, onClear }: { view: ScriptView; onClear: () => void }) {
  if (view.kind === 'idle') return null
  return (
    <div
      className="note-code-output"
      contentEditable={false}
      {...{ [FENCED_RENDER_ATTRIBUTE]: '' }}
    >
      {view.kind === 'running' ? (
        <p className="note-code-output-status" role="status">
          {view.python === null
            ? text.running
            : view.python === 'start'
              ? text.loadingPython
              : view.python.total === null
                ? text.loadingPythonBytes(mb(view.python.loaded), null)
                : text.loadingPythonBytes(mb(view.python.loaded), mb(view.python.total))}
        </p>
      ) : (
        <Result result={view.result} onClear={onClear} />
      )}
    </div>
  )
}

function Result({ result, onClear }: { result: ScriptResult; onClear: () => void }) {
  const { tone, label } = headline(result)
  const error = result.error
  return (
    <>
      <div className="note-code-output-head" data-tone={tone}>
        <p role="status">{label}</p>
        <button type="button" className="note-code-clear" onClick={onClear}>
          <Eraser aria-hidden="true" />
          <span>{text.clear}</span>
        </button>
      </div>
      {result.output.length === 0 && result.value === undefined && error === undefined ? (
        <p className="note-code-output-empty">{text.noOutput}</p>
      ) : null}
      {result.output.length > 0 ? (
        <pre className="note-code-output-text">
          {result.output.map((chunk, index) => (
            <span
              key={index}
              data-stream={chunk.stream}
              title={chunk.stream === 'stderr' ? text.stderr : undefined}
            >
              {chunk.text}
            </span>
          ))}
          {result.outputTruncated ? (
            <span className="note-code-output-cut">{`\n${text.truncated}`}</span>
          ) : null}
        </pre>
      ) : null}
      {result.value === undefined ? null : (
        <pre className="note-code-output-text" data-value="">
          {result.value.kind === 'json' ? JSON.stringify(result.value.value) : result.value.text}
        </pre>
      )}
      {error === undefined ? null : (
        <p className="note-code-output-error">
          {error.message === '' ? error.name : `${error.name}: ${error.message}`}
          {error.line === undefined ? '' : ` (${text.line(error.line)})`}
        </p>
      )}
    </>
  )
}
