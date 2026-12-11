import { useEffect, useMemo, useState, useSyncExternalStore, type Ref } from 'react'
import type { StudyState, StudyStep } from '@/features/study'
import type { LocalStore } from '@/platform/types'
import { useIndexData, useOpenVault, useVaultIndex } from '@/session'
import { pathKey, type FocusSubject, type VaultIndex } from '@/vault'
import { Spinner } from '@/ui'
import { registerCommands } from '@/kernel'
import { createDeviceValue, studySessionKey, type DeviceValue } from './device-store'
import { useLogVersion } from './events-host'
import { useFilesHost } from './files-host'
import { useFocusController } from './focus-host'
import { loadReviewModule } from './review-host'
import { moduleNotePath, navigate, routeOfPlace, useRoute, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Estudar agora, composed here: the study feature plans and follows the session, and each step is
// done in the screen that already exists for it (Revisão, a problem's workspace, the course screen).
// No feature imports another: this host reads the index, starts the focus timer and moves the
// focused pane. The session lives only on this device, under `study-session:<vaultId>`.

type StudyModule = typeof import('@/features/study')

let modulePromise: Promise<StudyModule> | null = null

export function loadStudyModule(): Promise<StudyModule> {
  modulePromise ??= import('@/features/study').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

/** A summary older than this is not shown again: the next visit plans a new session. */
const STALE_SUMMARY_MS = 6 * 60 * 60_000
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
/** How often the strip looks at the clock (the reviews' time budget). */
const TICK_MS = 10_000

interface Loaded {
  module: StudyModule
  store: DeviceValue<StudyState>
}

/** The study session of each vault on this page, once its code is loaded; null before. */
const loadedByVault = new Map<string, Loaded>()
const loadListeners = new Set<() => void>()

async function ensureStudy(local: LocalStore, vaultId: string): Promise<Loaded> {
  const known = loadedByVault.get(vaultId)
  if (known !== undefined) return known
  const module = await loadStudyModule()
  const again = loadedByVault.get(vaultId)
  if (again !== undefined) return again
  const store = createDeviceValue(local, studySessionKey(vaultId), (stored) => {
    const state = module.parseStudyState(stored)
    if (state?.endedAt != null && Date.now() - state.endedAt > STALE_SUMMARY_MS) return null
    return state
  })
  // Known once the stored session was read: the screens never show "no session" before that.
  await store.ready
  const settled = loadedByVault.get(vaultId)
  if (settled !== undefined) return settled
  const loaded = { module, store }
  loadedByVault.set(vaultId, loaded)
  for (const listener of [...loadListeners]) listener()
  return loaded
}

function useLoaded(vaultId: string): Loaded | null {
  return useSyncExternalStore(
    (listener) => {
      loadListeners.add(listener)
      return () => {
        loadListeners.delete(listener)
      }
    },
    () => loadedByVault.get(vaultId) ?? null,
  )
}

/** Where a step is done: the screen that exists for it. */
export function stepRoute(step: StudyStep): Route | null {
  switch (step.kind) {
    case 'review':
      return { name: 'review', start: true }
    case 'problem':
      return routeOfPlace({ name: 'item', path: `${step.dir}/problem.md` })
    case 'lesson':
      return { name: 'course', dir: step.dir, lesson: step.target }
    case 'empty':
      return null
  }
}

/** Whether `route` shows the step (Revisão, its problem, its lesson). */
export function showsStep(route: Route, step: StudyStep): boolean {
  switch (step.kind) {
    case 'review':
      return route.name === 'review'
    case 'problem': {
      // Its workspace: the module's place about the problem's statement.
      const shown = moduleNotePath(route)
      return shown !== null && pathKey(shown) === pathKey(`${step.dir}/problem.md`)
    }
    case 'lesson':
      return (
        route.name === 'course' &&
        pathKey(route.dir) === pathKey(step.dir) &&
        route.lesson === step.target
      )
    case 'empty':
      return false
  }
}

/** The focus subject of a session: its problem, else its lesson (a review has none). */
function subjectOf(steps: readonly StudyStep[]): FocusSubject | undefined {
  for (const step of steps) {
    if (step.kind === 'problem') {
      return step.id === undefined
        ? { kind: 'problem', path: step.path }
        : { kind: 'problem', id: step.id, path: step.path }
    }
  }
  for (const step of steps) {
    if (step.kind === 'lesson') {
      return step.id === undefined
        ? { kind: 'lesson', path: step.path }
        : { kind: 'lesson', id: step.id, path: step.path }
    }
  }
  return undefined
}

/** Reviews done today now, as the queue counts them. */
async function reviewsToday(index: VaultIndex | null): Promise<number | null> {
  if (index === null) return null
  try {
    return (await index.reviewQueue(new Date().toISOString(), TIME_ZONE)).counts.doneToday
  } catch {
    return null
  }
}

interface StudyActions {
  start: (steps: StudyStep[]) => Promise<void>
  /** The current step is over: done when its work is, else skipped. */
  next: (complete: boolean) => Promise<void>
  end: () => Promise<void>
  goToStep: () => void
  dismiss: () => void
  again: () => void
}

/** The session of the open vault and what can be done with it; null until its code is loaded. */
function useStudy(): { loaded: Loaded | null; state: StudyState | null; actions: StudyActions } {
  const vault = useOpenVault()
  const vaultId = vault.info.vaultId
  const loaded = useLoaded(vaultId)
  const store = loaded?.store ?? null
  const state = useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => store?.getSnapshot() ?? null,
  )
  const index = useVaultIndex()
  const focus = useFocusController()
  const announce = useAnnounce()

  const actions = useMemo<StudyActions>(() => {
    const current = () => store?.getSnapshot() ?? null
    /** Reviews done while the session's reviews step was the current one. */
    const reviewsDetail = async (state: StudyState) => {
      const step = loaded?.module.activeStep(state)
      if (step?.step.kind !== 'review') return {}
      const today = await reviewsToday(index)
      return today === null ? {} : { reviews: Math.max(0, today - state.reviewsBefore) }
    }
    /** Stops the focus session this session started, if it still runs; never another one. */
    const finishFocus = async (state: StudyState) => {
      if (focus === null || loaded === null) return
      if (loaded.module.ownsFocus(state, focus.getState().session?.id ?? null))
        await focus.stop().catch(() => undefined)
    }
    const afterChange = async (next: StudyState) => {
      await store?.set(next)
      if (next.endedAt !== null) {
        await finishFocus(next)
        announce(loaded?.module.studyStrings.strip.ended ?? '', 'positive')
        navigate({ name: 'study' })
        return
      }
      const step = loaded?.module.activeStep(next)
      const route = step === null || step === undefined ? null : stepRoute(step.step)
      if (route !== null) navigate(route)
    }
    return {
      async start(steps) {
        if (loaded === null || store === null) return
        const now = Date.now()
        const before = (await reviewsToday(index)) ?? 0
        // The id of the focus session started here: the end stops that one only.
        let focusId: string | null = null
        if (focus !== null && focus.getState().session === null) {
          try {
            await focus.start(0, subjectOf(steps), { countUp: true })
            focusId = focus.getState().session?.id ?? null
          } catch {
            focusId = null
          }
        }
        const state = loaded.module.startStudy(steps, now, { reviewsBefore: before, focusId })
        await afterChange(state)
      },
      async next(complete) {
        const state = current()
        if (loaded === null || state === null) return
        const detail = await reviewsDetail(state)
        await afterChange(
          loaded.module.advance(state, Date.now(), complete ? 'done' : 'skipped', detail),
        )
      },
      async end() {
        const state = current()
        if (loaded === null || state === null) return
        const detail = await reviewsDetail(state)
        await afterChange(loaded.module.endStudy(state, Date.now(), detail))
      },
      goToStep() {
        const state = current()
        const step = state === null ? null : (loaded?.module.activeStep(state) ?? null)
        const route = step === null ? null : stepRoute(step.step)
        if (route !== null) navigate(route)
      },
      dismiss() {
        void store?.set(null)
        navigate({ name: 'home' })
      },
      again() {
        void store?.set(null)
      },
    }
  }, [announce, focus, index, loaded, store])

  return { loaded, state, actions }
}

// ---- the route ------------------------------------------------------------------------------

/** What a new session would hold, read from the index (the review queue, patterns, courses). */
async function readPlan(index: VaultIndex): Promise<StudyStep[]> {
  const now = new Date()
  const [study, review, queue, patterns, courses, tracks] = await Promise.all([
    loadStudyModule(),
    loadReviewModule(),
    index.reviewQueue(now.toISOString(), TIME_ZONE),
    index.patterns(now.toISOString(), TIME_ZONE),
    index.courses(),
    index.tracks(),
  ])
  return study.planStudy({
    review: {
      ready: !review.nothingToReview(queue, now.getTime()),
      due: queue.counts.due,
      fresh: queue.fresh.length,
    },
    dueItems: queue.due,
    patterns,
    courses,
    tracks,
  })
}

/** Estudar agora: plans a session, follows the one going on, or sums up the last. */
export function StudyRoute({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const { local } = useFilesHost()
  const vault = useOpenVault()
  const vaultId = vault.info.vaultId
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [starting, setStarting] = useState(false)
  const { loaded, state, actions } = useStudy()
  const focus = useFocusController()
  const focusState = useSyncExternalStore(
    (listener) => focus?.subscribe(listener) ?? (() => undefined),
    () => focus?.getState() ?? null,
  )
  const logVersion = useLogVersion()

  useEffect(() => {
    let alive = true
    ensureStudy(local, vaultId).then(
      () => undefined,
      () => {
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [attempt, local, vaultId])

  const read = useMemo(
    () => (index: VaultIndex) => readPlan(index),
    // Read again when this page wrote to the log, or on "Tentar de novo".
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logVersion, attempt],
  )
  const plan = useIndexData(read)

  if (loaded === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.commands.study}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.study.loadFailed}</p>
              <button
                type="button"
                className="ui-button"
                data-variant="secondary"
                data-size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                <span className="ui-button-label">{strings.notes.retry}</span>
              </button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.study.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  const { StudyScreen } = loaded.module
  return (
    <StudyScreen
      headingRef={headingRef}
      state={state}
      plan={
        plan.status === 'ready'
          ? { status: 'ready', steps: plan.value }
          : plan.status === 'error'
            ? { status: 'error' }
            : { status: 'loading' }
      }
      focusRunning={focusState?.session != null}
      starting={starting}
      onStart={() => {
        if (plan.status !== 'ready') return
        setStarting(true)
        void actions.start(plan.value).finally(() => {
          setStarting(false)
        })
      }}
      onRetry={() => {
        setAttempt((value) => value + 1)
      }}
      onGoToStep={actions.goToStep}
      onEnd={() => {
        void actions.end()
      }}
      onDismiss={actions.dismiss}
      onAgain={actions.again}
    />
  )
}

// ---- the strip ------------------------------------------------------------------------------

/** What the log says about the current step, read again as the log and the clock move. */
function useStepFacts(loaded: Loaded, state: StudyState) {
  const logVersion = useLogVersion()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((value) => value + 1)
    }, TICK_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])
  const step = loaded.module.activeStep(state)?.step ?? null
  const read = useMemo(
    () => async (index: VaultIndex) => {
      const now = new Date()
      const facts = { reviewReady: true, attemptAt: null, lessonDoneAt: null } as {
        reviewReady: boolean
        attemptAt: string | null
        lessonDoneAt: string | null
      }
      let reviews = 0
      if (step?.kind === 'review') {
        const [review, queue] = await Promise.all([
          loadReviewModule(),
          index.reviewQueue(now.toISOString(), TIME_ZONE),
        ])
        facts.reviewReady = !review.nothingToReview(queue, now.getTime())
        reviews = Math.max(0, queue.counts.doneToday - state.reviewsBefore)
      } else if (step?.kind === 'problem') {
        const problem = (await index.problems()).find(
          (item) => pathKey(item.dir) === pathKey(step.dir),
        )
        facts.attemptAt = problem?.lastAttemptAt ?? null
      } else if (step?.kind === 'lesson') {
        const course = (await index.courses()).find(
          (item) => pathKey(item.dir) === pathKey(step.dir),
        )
        const lesson = course?.lessons.find((item) => item.target === step.target)
        facts.lessonDoneAt = lesson?.done === true ? (lesson.doneAt ?? null) : null
      }
      return { facts, reviews, at: now.getTime() }
    },
    // A new reading when the step changes, the log was written, or the clock moved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, logVersion, tick, state.reviewsBefore],
  )
  const measured = useIndexData(read)
  return measured.status === 'ready' ? measured.value : null
}

/** The session's strip at the top of the sheet, while a session goes on. */
export function StudyStripSlot() {
  const { local } = useFilesHost()
  const vault = useOpenVault()
  const vaultId = vault.info.vaultId
  const loaded = useLoaded(vaultId)

  // A session stored by an earlier visit (a reload) brings the strip's code in.
  useEffect(() => {
    if (loaded !== null) return
    let alive = true
    void local
      .get<unknown>(studySessionKey(vaultId))
      .then((stored) => {
        if (alive && stored !== undefined) return ensureStudy(local, vaultId)
        return undefined
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [loaded, local, vaultId])

  if (loaded === null) return null
  return <StripWiring loaded={loaded} />
}

function StripWiring({ loaded }: { loaded: Loaded }) {
  const { state, actions } = useStudy()
  const route = useRoute()
  if (state?.endedAt !== null) return null
  return <ActiveStrip loaded={loaded} state={state} actions={actions} route={route} />
}

function ActiveStrip({
  loaded,
  state,
  actions,
  route,
}: {
  loaded: Loaded
  state: StudyState
  actions: StudyActions
  route: Route
}) {
  const { module } = loaded
  const text = module.studyStrings.strip
  const reading = useStepFacts(loaded, state)
  const current = module.activeStep(state)
  // The time of the last reading (it is read again every few seconds), never the clock in render.
  const now = reading?.at ?? state.startedAt
  const complete = reading !== null && module.stepComplete(state, reading.facts, now)
  const away = current === null ? false : !showsStep(route, current.step)

  let status = ''
  let completeMessage: string | null = null
  if (current !== null) {
    switch (current.step.kind) {
      case 'review': {
        const spent = module.minutesText(now - (current.startedAt ?? now))
        status = text.reviewTime(spent)
        if (complete) {
          completeMessage = reading.facts.reviewReady ? text.reviewTimeUp : text.reviewQueueDone
          status = completeMessage
        }
        break
      }
      case 'problem':
        status = complete ? text.problemDone : text.problemHint
        completeMessage = complete ? text.problemDone : null
        break
      case 'lesson':
        status = complete ? text.lessonDone : text.lessonHint
        completeMessage = complete ? text.lessonDone : null
        break
      case 'empty':
        break
    }
  }

  // The palette can do what the strip does.
  useEffect(
    () =>
      registerCommands([
        {
          id: 'study.next',
          title: complete ? strings.commands.studyNext : strings.commands.studySkip,
          group: strings.commands.groups.study,
          keywords: ['estudar', 'etapa', 'proxima', 'pular', 'sessao'],
          run: () => actions.next(complete),
        },
        {
          id: 'study.back',
          title: strings.commands.studyBack,
          group: strings.commands.groups.study,
          keywords: ['estudar', 'etapa', 'voltar', 'sessao'],
          run: actions.goToStep,
          when: () => away,
        },
        {
          id: 'study.end',
          title: strings.commands.studyEnd,
          group: strings.commands.groups.study,
          keywords: ['estudar', 'encerrar', 'parar', 'sessao'],
          run: actions.end,
        },
      ]),
    [actions, away, complete],
  )

  const { StudyStrip } = module
  return (
    <StudyStrip
      state={state}
      complete={complete}
      status={status}
      completeMessage={completeMessage}
      away={away}
      onNext={() => {
        void actions.next(complete)
      }}
      onBack={actions.goToStep}
      onEnd={() => {
        void actions.end()
      }}
    />
  )
}

/** "Estudar agora" in the palette; registered while a vault is open. */
export function useStudyCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.study',
          title: strings.commands.study,
          group: strings.commands.groups.study,
          keywords: ['estudar', 'agora', 'sessao', 'guiada', 'comecar', 'revisao', 'aula'],
          run: () => {
            navigate({ name: 'study' })
          },
        },
      ]),
    [],
  )
}
