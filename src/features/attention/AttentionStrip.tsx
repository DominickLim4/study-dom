import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
import type { IndexedTask } from '@/vault'
import {
  GentleNudge,
  NextStepRow,
  ResumeBanner,
  TimeBar,
  TimeWords,
  type FocusClock,
  type TaskChoices,
  type TaskOption,
} from './AttentionWork'
import type { AttentionPrefs } from './prefs'
import { parseStep, stepKey, type Step, type StepSource } from './steps'
import { usePresence } from './use-presence'

// The attention mode at the top of the sheet, put together: the step kept on the device per vault,
// the clocks, the tasks to pick from, and the prompts on coming back or after a long idle.

type TaskSource = Extract<StepSource, { kind: 'task' }>

export interface AttentionStripProps {
  prefs: AttentionPrefs
  /** The device store: the step is kept there, never in the vault. */
  local: LocalStore
  vaultId: string
  focus: FocusClock | null
  /** What the focused pane shows (its address), and its title. */
  pageKey: string
  pageTitle: string | null
  /** Every task of the vault, or null while they are read. */
  tasks: readonly IndexedTask[] | null
  /** Today's local date, 'AAAA-MM-DD'. */
  today: string
  /** The tasks as the index has them now, to find a step's task again. */
  readTasks: () => Promise<IndexedTask[]>
  /** Ticks a task through the tasks' own path; resolves to whether it was saved. */
  tickTask: (task: IndexedTask) => Promise<boolean>
  /** Changes when the palette asks to set the step. */
  pickRequest: number
  /** Puts the keyboard back in the focused pane, when the element it was on is gone. */
  focusPane: () => void
}

function taskOption(task: IndexedTask, today: string): TaskOption {
  return {
    key: `${task.path}:${String(task.line)}`,
    text: task.text,
    title: task.title,
    overdue: task.due !== undefined && task.due < today,
    source: { kind: 'task', path: task.path, line: task.line, raw: task.raw, title: task.title },
  }
}

/** The task a step came from, as the index knows it now: same note and line text, nearest line. */
export function findTask(tasks: readonly IndexedTask[], source: TaskSource): IndexedTask | null {
  const candidates = tasks.filter((task) => task.path === source.path && task.raw === source.raw)
  if (candidates.length === 0) return null
  return candidates.reduce((best, task) =>
    Math.abs(task.line - source.line) < Math.abs(best.line - source.line) ? task : best,
  )
}

/** Open tasks due today or before (Hoje), oldest date first; and every open task, for search. */
export function taskChoices(tasks: readonly IndexedTask[] | null, today: string): TaskChoices {
  if (tasks === null) return { status: 'loading' }
  const open = tasks.filter((task) => !task.checked)
  const todays = open
    .filter((task) => task.due !== undefined && task.due <= today)
    .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? ''))
  return {
    status: 'ready',
    today: todays.map((task) => taskOption(task, today)),
    open: open.map((task) => taskOption(task, today)),
  }
}

/** A start time: the one given, or when this mounted (keyed by what it counts). */
function Since({ at, children }: { at: number | null; children: (at: number) => ReactNode }) {
  const [mounted] = useState(() => Date.now())
  return children(at ?? mounted)
}

function useStep(local: LocalStore, vaultId: string) {
  const key = stepKey(vaultId)
  const [step, setStep] = useState<{ key: string; value: Step | null } | null>(null)
  useEffect(() => {
    let alive = true
    local.get<unknown>(key).then(
      (value) => {
        if (alive) setStep((before) => before ?? { key, value: parseStep(value) })
      },
      () => {
        if (alive) setStep((before) => before ?? { key, value: null })
      },
    )
    return () => {
      alive = false
    }
  }, [key, local])
  const change = useCallback(
    (next: Step | null) => {
      setStep({ key, value: next })
      const saving = next === null ? local.delete(key) : local.set(key, next)
      saving.catch(() => undefined)
    },
    [key, local],
  )
  return { step: step?.key === key ? step.value : null, change }
}

export function AttentionStrip({
  prefs,
  local,
  vaultId,
  focus,
  pageKey,
  pageTitle,
  tasks,
  today,
  readTasks,
  tickTask,
  pickRequest,
  focusPane,
}: AttentionStripProps) {
  const { step, change } = useStep(local, vaultId)
  const [localPick, setLocalPick] = useState(0)
  const [away, setAway] = useState<{ ms: number; title: string | null } | null>(null)
  const [nudging, setNudging] = useState(false)
  const strip = useRef<HTMLDivElement>(null)

  // The element that had the keyboard last in the work area, for "Continuar".
  const lastFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (target.closest('.app-sheet') === null || target.closest('.att-strip') !== null) return
      lastFocus.current = target
    }
    document.addEventListener('focusin', onFocus)
    return () => {
      document.removeEventListener('focusin', onFocus)
    }
  }, [])

  const backToWork = useCallback(() => {
    const target = lastFocus.current
    if (target?.isConnected === true) target.focus({ preventScroll: true })
    else focusPane()
  }, [focusPane])

  /** After a prompt closes: the keyboard goes back to the work only if it was in the strip. */
  const leaving = () =>
    strip.current?.contains(document.activeElement) === true ? backToWork : () => undefined

  usePresence({
    resumeMs: prefs.resume ? prefs.resumeMinutes * 60_000 : null,
    nudgeMs: prefs.nudge && step !== null ? prefs.nudgeMinutes * 60_000 : null,
    onReturn: (ms) => {
      setNudging(false)
      setAway({ ms, title: pageTitle })
    },
    onNudge: () => {
      setNudging(true)
    },
    onTyping: () => {
      setAway(null)
    },
  })

  const choices = useMemo(() => taskChoices(tasks, today), [tasks, today])

  const tick = useCallback(
    async (source: TaskSource): Promise<boolean> => {
      const task = findTask(await readTasks(), source)
      if (task === null) return false
      if (task.checked) return true
      return tickTask(task)
    },
    [readTasks, tickTask],
  )

  const stepSince = step === null ? null : Date.parse(step.since)
  const kind = stepSince === null ? ('page' as const) : ('step' as const)
  const clockKey = stepSince === null ? pageKey : `step:${String(stepSince)}`
  const words = prefs.time ? (
    <Since key={clockKey} at={stepSince}>
      {(at) => <TimeWords focus={focus} since={{ kind, at }} />}
    </Since>
  ) : null
  const close = (hide: () => void) => {
    const after = leaving()
    hide()
    after()
  }
  return (
    <div ref={strip} className="att-strip">
      {prefs.time ? (
        <Since key={clockKey} at={stepSince}>
          {(at) => <TimeBar focus={focus} since={{ kind, at }} />}
        </Since>
      ) : null}
      {prefs.step ? (
        <NextStepRow
          step={step}
          onStepChange={change}
          tasks={choices}
          onTick={tick}
          pickRequest={pickRequest + localPick}
          time={words}
        />
      ) : words === null ? null : (
        <div className="att-step att-step-time">{words}</div>
      )}
      {away === null ? null : (
        <ResumeBanner
          awayMs={away.ms}
          openTitle={away.title}
          stepText={step?.text ?? null}
          onContinue={() => {
            setAway(null)
            backToWork()
          }}
          onClose={() => {
            close(() => {
              setAway(null)
            })
          }}
        />
      )}
      {nudging && step !== null && away === null ? (
        <GentleNudge
          stepText={step.text}
          onYes={() => {
            close(() => {
              setNudging(false)
            })
          }}
          onChange={() => {
            setNudging(false)
            setLocalPick((value) => value + 1)
          }}
          onGone={() => {
            close(() => {
              setNudging(false)
            })
          }}
        />
      ) : null}
    </div>
  )
}
