import { ExternalLink, FileText, Play, Plus, Square } from 'lucide-react'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import {
  Button,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Notice,
  SegmentedControl,
  Spinner,
} from '@/ui'
import type { VaultPath } from '@/platform/types'
import { dismissFresh, isFresh } from '@/features/problems/create/fresh'
import { RUN_LIMITS, run, type CaseStatus, type RunResult } from '@/runner'
import {
  SOLUTION_LANGS,
  TESTS_VERSION,
  createSolution,
  entryFromTitle,
  listSolutions,
  pathKey,
  problemFiles,
  saveTests,
  testsText,
  type AttemptRating,
  type IndexedProblem,
  type ProblemTests,
  type SolutionFile,
  type SolutionLang,
  type VaultIndex,
} from '@/vault'
import { useIndexData } from '@/session'
import { readTestsText, type TestsText } from '@/features/problems/case-input'
import { DifficultyMark } from '@/features/problems/marks'
import type { ProblemsRuntime } from '@/features/problems/runtime'
import { Stopwatch } from '@/features/problems/stopwatch'
import { problemsStrings } from '@/features/problems/strings'
import { ConcludeDialog, StopwatchControl } from './Attempt'
import { CasesPanel, caseLabel } from './CasesPanel'
import { FileBanner, SaveState } from './FileState'
import { LessonDialog } from './Lesson'
import { useAreaMode, useBufferView, useOpenBuffer } from './hooks'
import { OutputPanel, type PythonLoad, type RunView } from './OutputPanel'

const text = problemsStrings

// CodeMirror is most of the weight of the workspace: it loads when an editor is first shown.
const CodeEditor = lazy(() => import('./CodeEditor'))

export type Announce = (
  message: string,
  tone?: 'positive' | 'negative',
  options?: { action?: { label: string; run: () => void } },
) => void

/** What the app's commands can ask of the workspace in the focused pane. */
export interface WorkspaceActions {
  run: () => void
  conclude: () => void
  canRun: () => boolean
  canConclude: () => boolean
}

/** Sizes of the areas in percent, remembered on the device. */
export interface AreaSizes {
  /** Code beside the rest. */
  main?: readonly number[]
  /** Cases above the output, beside the code. */
  side?: readonly number[]
  /** Code, cases and output stacked (a medium pane). */
  stack?: readonly number[]
}

export interface AreaLayout {
  initial: AreaSizes
  save: (sizes: AreaSizes) => void
}

export interface ProblemWorkspaceProps {
  runtime: ProblemsRuntime
  dir: VaultPath
  headingRef: Ref<HTMLHeadingElement>
  /** The pane's own controls, at the end of the header. */
  chrome?: ReactNode
  announce: Announce
  statementHref: string
  /** The list of problems: the way back, before the title. */
  listHref?: string
  /** True when the statement opens in a pane beside this one; false when it opens here. */
  statementBeside: boolean
  onOpenStatement: () => void
  /** The problem is open in another pane: show it there. False when no pane shows it any more. */
  onShowElsewhere: () => boolean
  registerActions: (actions: WorkspaceActions) => () => void
  areas: AreaLayout
  /** 'Mod+Enter' as shown on this platform, and as aria-keyshortcuts. */
  runShortcut: { label: string; aria: string }
}

type Opening =
  | { kind: 'loading' }
  | { kind: 'elsewhere' }
  | { kind: 'failed'; reason: 'not-found' | 'read' }
  | { kind: 'open'; problem: IndexedProblem; solutions: SolutionFile[] }

function folderOf(dir: VaultPath): string {
  return dir.slice(dir.lastIndexOf('/') + 1)
}

function sameSolutions(a: readonly SolutionFile[], b: readonly SolutionFile[]): boolean {
  return a.length === b.length && a.every((file, index) => file.path === b[index]?.path)
}

/** The solution last chosen for each problem in this page, so a remount comes back to it. */
const lastChosen = new Map<string, VaultPath>()

/** Python loads once per page; after that a run starts at once. */
let pythonReady = false

const readProblems = (index: VaultIndex) => index.problems()

/** A problem of the vault in a pane: the code, its cases, the output and the attempt. */
export function ProblemWorkspace(props: ProblemWorkspaceProps) {
  const { runtime, dir, headingRef, chrome, listHref } = props
  const { fs } = runtime
  const [attempt, setAttempt] = useState(0)
  const [holder] = useState(() => Symbol('problem workspace'))
  const key = pathKey(dir)

  // One workspace per problem in this page.
  const [claim, setClaim] = useState<{ attempt: number; ok: boolean } | null>(null)
  useEffect(() => {
    let current = true
    void Promise.resolve().then(() => {
      if (current) setClaim({ attempt, ok: runtime.claim(dir, holder) })
    })
    return () => {
      current = false
      runtime.unclaim(dir, holder)
    }
  }, [runtime, dir, holder, attempt])

  // The problem's facts come from the index (it already read problem.md and the log).
  const indexed = useIndexData(readProblems)
  const problem =
    indexed.status === 'ready'
      ? indexed.value.find((candidate) => pathKey(candidate.dir) === key)
      : undefined

  // Solutions are listed from the folder itself, so a new one shows at once.
  const [solutions, setSolutions] = useState<
    { attempt: number; files: SolutionFile[] } | { attempt: number; failed: true } | null
  >(null)
  useEffect(() => {
    let current = true
    const load = () => {
      listSolutions(fs, dir).then(
        (files) => {
          if (!current) return
          setSolutions((previous) =>
            previous !== null &&
            'files' in previous &&
            previous.attempt === attempt &&
            sameSolutions(previous.files, files)
              ? previous
              : { attempt, files },
          )
        },
        () => {
          if (current) setSolutions({ attempt, failed: true })
        },
      )
    }
    load()
    const stop = fs.watch((paths) => {
      const touched = paths.some((path) => {
        const changed = pathKey(path)
        return changed === '' || changed === key || changed.startsWith(`${key}/`)
      })
      if (touched) load()
    })
    return () => {
      current = false
      stop()
    }
  }, [fs, dir, key, attempt])

  // Not in the index: being indexed (just created), or gone.
  const [present, setPresent] = useState<{ attempt: number; exists: boolean } | null>(null)
  const unindexed = indexed.status === 'ready' && problem === undefined
  useEffect(() => {
    if (!unindexed) return
    let current = true
    fs.stat(problemFiles(dir).path).then(
      (stat) => {
        if (current) setPresent({ attempt, exists: stat !== null })
      },
      () => {
        if (current) setPresent({ attempt, exists: true })
      },
    )
    return () => {
      current = false
    }
  }, [fs, dir, unindexed, attempt, indexed])

  let opening: Opening
  if (claim?.attempt === attempt && !claim.ok) opening = { kind: 'elsewhere' }
  else if (indexed.status === 'error' || (solutions !== null && 'failed' in solutions)) {
    opening = { kind: 'failed', reason: 'read' }
  } else if (unindexed && present?.attempt === attempt && !present.exists) {
    opening = { kind: 'failed', reason: 'not-found' }
  } else if (
    claim?.attempt === attempt &&
    problem !== undefined &&
    solutions?.attempt === attempt &&
    'files' in solutions
  ) {
    opening = { kind: 'open', problem, solutions: solutions.files }
  } else {
    opening = { kind: 'loading' }
  }

  const retry = () => {
    setAttempt((value) => value + 1)
  }

  const title = problem?.title ?? folderOf(dir)
  const head = (middle: ReactNode = null, end: ReactNode = null) => (
    <header className="prob-ws-head">
      {listHref === undefined ? null : (
        <a className="prob-ws-back" href={listHref}>
          {text.workspace.list}
        </a>
      )}
      <h1 ref={headingRef} className="prob-ws-title" tabIndex={-1}>
        {title}
      </h1>
      {middle}
      <span className="prob-ws-head-end">
        {end}
        {chrome === undefined || chrome === null ? null : (
          <span className="prob-ws-chrome">{chrome}</span>
        )}
      </span>
    </header>
  )

  switch (opening.kind) {
    case 'loading':
      return (
        <div className="prob-ws" aria-busy="true">
          {head()}
          <p className="prob-ws-message" role="status">
            <Spinner size={14} label={null} />
            {text.workspace.loading}
          </p>
        </div>
      )
    case 'elsewhere':
      return (
        <div className="prob-ws">
          {head()}
          <div className="prob-ws-message">
            <p>{text.workspace.elsewhere}</p>
            <Button
              size="sm"
              onClick={() => {
                if (!props.onShowElsewhere()) retry()
              }}
            >
              {text.workspace.showElsewhere}
            </Button>
          </div>
        </div>
      )
    case 'failed':
      return (
        <div className="prob-ws">
          {head()}
          <div className="prob-ws-message" role="alert">
            <p>
              {opening.reason === 'not-found' ? text.workspace.notFound : text.workspace.readFailed}
            </p>
            <Button size="sm" onClick={retry}>
              {text.workspace.retry}
            </Button>
          </div>
        </div>
      )
    case 'open':
      return (
        <OpenWorkspace
          {...props}
          problem={opening.problem}
          solutions={opening.solutions}
          head={head}
        />
      )
  }
}

type Tab = 'code' | 'cases' | 'output'

/**
 * The least heights of the areas when they are stacked, in rem so they grow with the text: the
 * code keeps its header and, below it, the language buttons of a problem without a solution (or a
 * few lines of code) whole; the cases and the output keep at least their headers. A pane that gets
 * shorter (its statement opening below it) no longer puts the buttons under the cases.
 */
const STACKED_CODE_MIN = '10rem'
const STACKED_AREA_MIN = '3rem'

interface LastRun {
  path: VaultPath
  lang: SolutionLang
  name: string
  code: string
  tests: string
  result: RunResult
}

function OpenWorkspace({
  runtime,
  dir,
  announce,
  statementHref,
  statementBeside,
  onOpenStatement,
  registerActions,
  areas,
  runShortcut,
  problem,
  solutions,
  head,
}: ProblemWorkspaceProps & {
  problem: IndexedProblem
  solutions: SolutionFile[]
  head: (middle?: ReactNode, end?: ReactNode) => ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const mode = useAreaMode(root)
  const narrow = mode === 'tabs'
  // A problem the guide just made opens with a short note on where to start.
  const [firstRun, setFirstRun] = useState(() => isFresh(dir))
  const [tab, setTab] = useState<Tab>('code')

  // ---- the solution file --------------------------------------------------------------------
  const [chosen, setChosen] = useState<VaultPath | null>(() => lastChosen.get(pathKey(dir)) ?? null)
  // A solution just created here is shown before the folder listing catches up with it.
  const [created, setCreated] = useState<SolutionFile | null>(null)
  const solution =
    solutions.find((file) => chosen !== null && pathKey(file.path) === pathKey(chosen)) ??
    (created !== null && chosen !== null && pathKey(created.path) === pathKey(chosen)
      ? created
      : null) ??
    solutions[0] ??
    null
  const [solutionAttempt, setSolutionAttempt] = useState(0)
  const solutionOpened = useOpenBuffer(runtime, solution?.path ?? null, solutionAttempt)
  const solutionBuffer = solutionOpened.kind === 'open' ? solutionOpened.buffer : null
  const solutionView = useBufferView(solutionBuffer)
  const choose = useCallback(
    (path: VaultPath) => {
      lastChosen.set(pathKey(dir), path)
      setChosen(path)
    },
    [dir],
  )

  // ---- the cases ----------------------------------------------------------------------------
  const [testsAttempt, setTestsAttempt] = useState(0)
  const testsOpened = useOpenBuffer(runtime, problemFiles(dir).tests, testsAttempt)
  const testsBuffer = testsOpened.kind === 'open' ? testsOpened.buffer : null
  const testsView = useBufferView(testsBuffer)
  const [testsEdits, setTestsEdits] = useState(0)
  const tests: TestsText | null = useMemo(
    () => (testsBuffer === null ? null : readTestsText(testsBuffer.getText())),
    // The text changes on an edit here (testsEdits) or a new revision from the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [testsBuffer, testsView?.revision, testsEdits],
  )
  const changeTests = useCallback(
    (next: ProblemTests) => {
      if (testsBuffer === null) return
      testsBuffer.edit(testsText(next))
      setTestsEdits((value) => value + 1)
    },
    [testsBuffer],
  )
  const entry = tests?.ok === true ? tests.tests.entry : entryFromTitle(problem.title)

  // ---- the attempt --------------------------------------------------------------------------
  const [stopwatch] = useState(() => new Stopwatch())
  const [runView, setRunView] = useState<RunView>({ kind: 'idle' })
  const [lastRun, setLastRun] = useState<LastRun | null>(null)
  const [concluding, setConcluding] = useState(false)
  // "O que você errou?": offered after a failed attempt, and from the status line after any.
  const [lessonOpen, setLessonOpen] = useState(false)
  const running = useRef<AbortController | null>(null)

  const onCodeChange = useCallback(
    (next: string) => {
      solutionBuffer?.edit(next)
      stopwatch.touch()
    },
    [solutionBuffer, stopwatch],
  )

  const canRun =
    solutionBuffer !== null &&
    solution !== null &&
    tests?.ok === true &&
    tests.tests.cases.length > 0
  const runHint =
    tests?.ok === false
      ? text.run.needTests
      : tests?.ok === true && tests.tests.cases.length === 0
        ? text.run.needCases
        : null

  const runTests = useCallback(async () => {
    if (running.current !== null) return
    if (solutionBuffer === null || solution === null || tests?.ok !== true) return
    if (tests.tests.cases.length === 0) {
      announce(text.run.needCases, 'negative')
      return
    }
    stopwatch.touch()
    const controller = new AbortController()
    running.current = controller
    const lang = solution.lang
    const testsAtRun = testsBuffer?.getText() ?? ''
    const cases = tests.tests.cases.map(({ id, args, expected }) => ({ id, args, expected }))
    const timeoutMs = RUN_LIMITS.defaultTimeoutMs
    const firstPython: PythonLoad | null =
      lang === 'py' && !pythonReady ? { phase: 'download', loaded: 0, total: null } : null
    setRunView({ kind: 'running', python: firstPython, done: 0, total: cases.length })
    if (narrow) setTab('output')
    // The file is saved before it runs; a conflict does not stop the run.
    await solutionBuffer.flush()
    const code = solutionBuffer.getText()
    let result: RunResult
    try {
      result = await run(
        { lang, code, entry: tests.tests.entry, cases, timeoutMs },
        {
          signal: controller.signal,
          onProgress: (event) => {
            if (event.type === 'loading-python') {
              const python: PythonLoad =
                event.phase === 'download'
                  ? { phase: 'download', loaded: event.loaded, total: event.total }
                  : { phase: 'start' }
              setRunView((view) => (view.kind === 'running' ? { ...view, python } : view))
            } else if (event.type === 'started') {
              setRunView((view) => (view.kind === 'running' ? { ...view, python: null } : view))
            } else {
              setRunView((view) =>
                view.kind === 'running' ? { ...view, python: null, done: view.done + 1 } : view,
              )
            }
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
      running.current = null
    }
    if (lang === 'py' && result.outcome !== 'crashed') pythonReady = true
    setLastRun({ path: solution.path, lang, name: solution.name, code, tests: testsAtRun, result })
    setRunView({ kind: 'done', result, entry: tests.tests.entry, timeoutMs, stale: false })
  }, [announce, narrow, solution, solutionBuffer, stopwatch, tests, testsBuffer])

  const stop = () => {
    running.current?.abort()
  }

  const isRunning = runView.kind === 'running'
  const canConclude = lastRun !== null && problem.id !== undefined && !isRunning
  const startConclude = useCallback(() => {
    if (lastRun === null || problem.id === undefined) return
    setConcluding(true)
  }, [lastRun, problem.id])

  const record = async (
    rating: AttemptRating | undefined,
    wantsLesson: boolean,
  ): Promise<boolean> => {
    if (lastRun === null || problem.id === undefined) return false
    const result = await runtime.recordAttempt({
      problem: problem.id,
      solution: lastRun.name,
      lang: lastRun.lang,
      passed: lastRun.result.passed,
      total: lastRun.result.total,
      durationMs: Math.round(stopwatch.elapsed()),
      ...(rating === undefined ? {} : { rating }),
    })
    if (result.status === 'failed') return false
    const solved = lastRun.result.total > 0 && lastRun.result.passed === lastRun.result.total
    announce(
      result.status === 'written' ? text.attempt.written : text.attempt.queued,
      result.status === 'written' ? 'positive' : 'negative',
    )
    stopwatch.reset()
    setConcluding(false)
    // After a failed attempt the lesson form follows; after a solved one, only when asked.
    if (!solved || wantsLesson) setLessonOpen(true)
    return true
  }

  const lessonSaved = () => {
    setLessonOpen(false)
    announce(text.lesson.saved, 'positive')
  }

  // The commands of the palette act on this workspace while its pane has the focus.
  const latest = useRef({ runTests, startConclude, canRun, canConclude })
  useLayoutEffect(() => {
    latest.current = { runTests, startConclude, canRun, canConclude }
  })
  useEffect(
    () =>
      registerActions({
        run: () => {
          void latest.current.runTests()
        },
        conclude: () => {
          latest.current.startConclude()
        },
        canRun: () => latest.current.canRun && running.current === null,
        canConclude: () => latest.current.canConclude,
      }),
    [registerActions],
  )

  // A run abandoned with the pane: nothing waits for it.
  useEffect(
    () => () => {
      running.current?.abort()
    },
    [],
  )

  const shownRun: RunView =
    runView.kind === 'done' && lastRun !== null
      ? {
          ...runView,
          stale:
            solutionBuffer?.path !== lastRun.path ||
            solutionBuffer.getText() !== lastRun.code ||
            (testsBuffer?.getText() ?? '') !== lastRun.tests,
        }
      : runView
  const results = useMemo(() => {
    const map = new Map<string, CaseStatus>()
    if (runView.kind === 'done') {
      for (const result of runView.result.cases) map.set(result.id, result.status)
    }
    return map
  }, [runView])
  const labelOf = (id: string, index: number) => {
    const testCase =
      tests?.ok === true ? tests.tests.cases.find((item) => item.id === id) : undefined
    return caseLabel(testCase ?? {}, index)
  }

  const newSolution = (lang: SolutionLang) => {
    createSolution(runtime.fs, dir, lang, entry).then(
      (file) => {
        setCreated({ path: file.path, name: file.name, lang: file.lang })
        choose(file.path)
        announce(text.solution.created(file.name), 'positive')
      },
      () => {
        announce(text.solution.createFailed, 'negative')
      },
    )
  }

  const createTests = async () => {
    const fresh: ProblemTests = {
      v: TESTS_VERSION,
      entry: entryFromTitle(problem.title),
      cases: [],
    }
    await saveTests(runtime.fs, dir, fresh, null)
    setTestsAttempt((value) => value + 1)
  }

  // ---- layout -------------------------------------------------------------------------------
  const runButton = isRunning ? (
    <Button size="sm" icon={<Square />} onClick={stop}>
      {text.run.stop}
    </Button>
  ) : (
    <Button
      size="sm"
      variant="primary"
      icon={<Play />}
      disabled={!canRun}
      title={runHint ?? `${text.run.runLabel} (${runShortcut.label})`}
      aria-keyshortcuts={runShortcut.aria}
      onClick={() => {
        void runTests()
      }}
    >
      {text.run.run}
    </Button>
  )

  const codeArea = (
    <section className="prob-area prob-code" aria-label={text.workspace.tabs.code}>
      <div className="prob-area-head prob-code-head">
        {solutions.length === 0 ? null : (
          <label className="prob-solution-pick">
            <span className="ui-visually-hidden">{text.solution.choose}</span>
            <select
              className="prob-select"
              value={solution?.path ?? ''}
              onChange={(event) => {
                choose(event.target.value)
              }}
            >
              {solutions.map((file) => (
                <option key={file.path} value={file.path}>
                  {file.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Menu>
          <MenuTrigger asChild>
            <Button size="sm" variant="ghost" icon={<Plus />}>
              {text.solution.new}
            </Button>
          </MenuTrigger>
          <MenuContent>
            {SOLUTION_LANGS.map((lang) => (
              <MenuItem
                key={lang}
                onSelect={() => {
                  newSolution(lang)
                }}
              >
                {text.lang[lang]}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <span className="prob-area-end">{runButton}</span>
      </div>
      <div className="prob-code-body">
        {solution === null ? (
          <div className="prob-quiet">
            <p>{text.solution.none}</p>
            <div className="prob-banner-actions">
              {SOLUTION_LANGS.map((lang) => (
                <Button
                  key={lang}
                  size="sm"
                  onClick={() => {
                    newSolution(lang)
                  }}
                >
                  {text.lang[lang]}
                </Button>
              ))}
            </div>
          </div>
        ) : solutionOpened.kind === 'open' ? (
          <Suspense
            fallback={
              <p className="prob-quiet" role="status">
                <Spinner size={14} label={null} />
                {text.workspace.loadingEditor}
              </p>
            }
          >
            <CodeEditor
              key={solutionOpened.buffer.path}
              value={solutionOpened.buffer.getText()}
              revision={solutionView?.revision ?? 0}
              lang={solution.lang}
              label={text.solution.editor(solution.name)}
              onChange={onCodeChange}
              onRun={() => {
                void runTests()
              }}
            />
          </Suspense>
        ) : solutionOpened.kind === 'missing' || solutionOpened.kind === 'failed' ? (
          <div className="prob-quiet" role="alert">
            <p>{text.workspace.readFailed}</p>
            <Button
              size="sm"
              onClick={() => {
                setSolutionAttempt((value) => value + 1)
              }}
            >
              {text.workspace.retry}
            </Button>
          </div>
        ) : (
          <p className="prob-quiet" role="status">
            <Spinner size={14} label={null} />
          </p>
        )}
      </div>
    </section>
  )

  const casesArea = (
    <CasesPanel
      opened={testsOpened}
      view={testsView}
      tests={tests}
      results={results}
      onChange={changeTests}
      onCreateTests={createTests}
      onRetry={() => {
        setTestsAttempt((value) => value + 1)
      }}
      announce={announce}
    />
  )
  const outputArea = <OutputPanel view={shownRun} labelOf={labelOf} />

  const banners = (
    <>
      {solutionBuffer !== null && solutionView !== null ? (
        <FileBanner
          buffer={solutionBuffer}
          view={solutionView}
          kind="solution"
          announce={announce}
          onCopy={choose}
        />
      ) : null}
      {testsBuffer !== null && testsView !== null ? (
        <FileBanner buffer={testsBuffer} view={testsView} kind="tests" announce={announce} />
      ) : null}
      {firstRun ? (
        <div className="prob-banner">
          <Notice tone="neutral" role="none" title={text.firstRun.title}>
            <div className="prob-first-run">
              <p>{text.firstRun.text(runShortcut.label)}</p>
              <Button
                size="sm"
                onClick={() => {
                  dismissFresh(dir)
                  setFirstRun(false)
                }}
              >
                {text.firstRun.dismiss}
              </Button>
            </div>
          </Notice>
        </div>
      ) : null}
    </>
  )

  const headMiddle = (
    <>
      {problem.difficulty === undefined ? null : <DifficultyMark difficulty={problem.difficulty} />}
      {solutionView === null ? null : <SaveState view={solutionView} />}
    </>
  )
  const headEnd = (
    <>
      <StopwatchControl stopwatch={stopwatch} />
      <Button
        size="sm"
        disabled={!canConclude}
        title={
          problem.id === undefined
            ? text.workspace.noId
            : lastRun === null
              ? text.attempt.needRun
              : undefined
        }
        aria-label={text.attempt.conclude}
        onClick={startConclude}
      >
        <span className="prob-label-long">{text.attempt.conclude}</span>
        <span className="prob-label-short" aria-hidden="true">
          {text.attempt.concludeShort}
        </span>
      </Button>
      <a
        className="prob-head-link"
        href={statementHref}
        aria-label={statementBeside ? text.workspace.statementBeside : text.workspace.statementHere}
        title={statementBeside ? text.workspace.statementBeside : text.workspace.statementHere}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          onOpenStatement()
        }}
      >
        <FileText aria-hidden="true" />
        <span className="prob-head-link-label">{text.workspace.statement}</span>
      </a>
      {problem.source === undefined ? null : (
        <a
          className="prob-head-link"
          href={problem.source}
          target="_blank"
          rel="noopener noreferrer"
          title={problem.source}
        >
          <ExternalLink aria-hidden="true" />
          <span className="prob-head-link-label">{text.workspace.source}</span>
        </a>
      )}
    </>
  )

  return (
    <div ref={root} className="prob-ws" data-mode={mode}>
      {head(headMiddle, headEnd)}
      {banners}
      {problem.issues.length > 0 && problem.id === undefined ? (
        <div className="prob-banner">
          <Notice tone="neutral" role="none">
            <p>{text.workspace.noId}</p>
          </Notice>
        </div>
      ) : null}
      {narrow ? (
        <>
          <div className="prob-ws-tabs">
            <SegmentedControl
              label={text.workspace.areas}
              value={tab}
              options={(['code', 'cases', 'output'] as const).map((value) => ({
                value,
                label: text.workspace.tabs[value],
              }))}
              onValueChange={setTab}
            />
          </div>
          <div className="prob-ws-single">
            {tab === 'code' ? codeArea : tab === 'cases' ? casesArea : outputArea}
          </div>
        </>
      ) : mode === 'stacked' ? (
        <Group
          className="prob-ws-areas"
          orientation="vertical"
          defaultLayout={{
            code: areas.initial.stack?.[0] ?? 40,
            cases: areas.initial.stack?.[1] ?? 25,
            output: areas.initial.stack?.[2] ?? 35,
          }}
          onLayoutChanged={(layout, meta) => {
            if (!meta.isUserInteraction) return
            areas.save({
              stack: [layout['code'] ?? 40, layout['cases'] ?? 25, layout['output'] ?? 35],
            })
          }}
        >
          <Panel id="code" className="prob-ws-panel" minSize={STACKED_CODE_MIN}>
            {codeArea}
          </Panel>
          <Separator
            className="prob-ws-separator"
            data-orientation="vertical"
            aria-label={text.workspace.resize}
          />
          <Panel id="cases" className="prob-ws-panel" minSize={STACKED_AREA_MIN}>
            {casesArea}
          </Panel>
          <Separator
            className="prob-ws-separator"
            data-orientation="vertical"
            aria-label={text.workspace.resize}
          />
          <Panel id="output" className="prob-ws-panel" minSize={STACKED_AREA_MIN}>
            {outputArea}
          </Panel>
        </Group>
      ) : (
        <Group
          className="prob-ws-areas"
          orientation="horizontal"
          defaultLayout={{
            code: areas.initial.main?.[0] ?? 55,
            side: areas.initial.main?.[1] ?? 45,
          }}
          onLayoutChanged={(layout, meta) => {
            if (!meta.isUserInteraction) return
            areas.save({ main: [layout['code'] ?? 55, layout['side'] ?? 45] })
          }}
        >
          <Panel id="code" className="prob-ws-panel" minSize="25%">
            {codeArea}
          </Panel>
          <Separator
            className="prob-ws-separator"
            data-orientation="horizontal"
            aria-label={text.workspace.resize}
          />
          <Panel id="side" className="prob-ws-panel" minSize="20%">
            <Group
              className="prob-ws-areas"
              orientation="vertical"
              defaultLayout={{
                cases: areas.initial.side?.[0] ?? 45,
                output: areas.initial.side?.[1] ?? 55,
              }}
              onLayoutChanged={(layout, meta) => {
                if (!meta.isUserInteraction) return
                areas.save({ side: [layout['cases'] ?? 45, layout['output'] ?? 55] })
              }}
            >
              <Panel id="cases" className="prob-ws-panel" minSize="15%">
                {casesArea}
              </Panel>
              <Separator
                className="prob-ws-separator"
                data-orientation="vertical"
                aria-label={text.workspace.resize}
              />
              <Panel id="output" className="prob-ws-panel" minSize="15%">
                {outputArea}
              </Panel>
            </Group>
          </Panel>
        </Group>
      )}
      {lastRun === null ? null : (
        <ConcludeDialog
          open={concluding}
          onOpenChange={setConcluding}
          passed={lastRun.result.passed}
          total={lastRun.result.total}
          stopwatch={stopwatch}
          onConfirm={record}
        />
      )}
      <LessonDialog
        open={lessonOpen}
        onOpenChange={setLessonOpen}
        path={problem.path}
        title={problem.title}
        fs={runtime.fs}
        onSaved={lessonSaved}
      />
    </div>
  )
}
