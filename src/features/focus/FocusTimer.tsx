import { ArrowUpFromDot, Pause, Play, Square, Timer, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/ui'
import type { FocusSubject } from '@/vault'
import {
  FOCUS_DEFAULT_MIN,
  FOCUS_PRESETS_MIN,
  clampMinutes,
  clockText,
  type FocusController,
  type FocusNotice,
} from './controller'
import { focusStrings as text } from './strings'
import './focus.css'

/** What a session would be about, as the app sees the focused pane. */
export interface FocusTopic {
  subject: FocusSubject
  /** How to name it: a note's title, a problem's. */
  label: string
}

export interface FocusTimerProps {
  controller: FocusController
  /** What the focused pane shows now, to start a session about it (null: nothing nameable). */
  topic: () => Promise<FocusTopic | null>
  /** The name of a running session's subject. */
  labelOf: (subject: FocusSubject) => string
  /** `ending` marks the message that a session ended: a break, where held news may come out. */
  announce: (message: string, tone?: 'positive' | 'negative', ending?: boolean) => void
}

const TICK_MS = 1000

export function noticeText(notice: FocusNotice): string {
  switch (notice.kind) {
    case 'recorded':
      if (notice.completed) return text.completed(notice.minutes)
      return notice.breakMinutes === undefined
        ? text.stopped(notice.minutes)
        : text.stoppedWithBreak(notice.minutes, notice.breakMinutes)
    case 'too-short':
      return text.tooShort
    case 'failed':
      return text.failed
  }
}

/**
 * The focus timer in the top bar: the time left (also in the window title) and a panel to start,
 * pause, resume or end a session and to see or clear its subject. No sound, no modal: an ending
 * is said in the status line and in the title.
 */
export function FocusTimer({ controller, topic, labelOf, announce }: FocusTimerProps) {
  const id = useId()
  const state = useSyncExternalStore(controller.subscribe, controller.getState)
  const { session, progress, notice } = state
  const running = session !== null && progress !== null
  const paused = progress?.paused === true
  const [open, setOpen] = useState(false)
  const [minutes, setMinutes] = useState(String(FOCUS_DEFAULT_MIN))
  const [next, setNext] = useState<FocusTopic | null>(null)
  const [withTopic, setWithTopic] = useState(true)
  const [busy, setBusy] = useState(false)
  // Folded to its icon (a narrow window, a phone), the timer says its name in a tooltip; with its
  // name or its clock on screen it needs none. Focus given back by the closing panel shows none.
  const nameShown = useRef<HTMLSpanElement>(null)
  const [tip, setTip] = useState(false)
  const returning = useRef(false)

  // The time left comes from the session's timestamps; this only asks to look again.
  useEffect(() => {
    if (session === null || paused) return
    const timer = setInterval(controller.tick, TICK_MS)
    return () => {
      clearInterval(timer)
    }
  }, [controller, paused, session])

  // A hidden tab's timers slow down: looking again when it shows catches up at once.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void controller.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [controller])

  // Each ending is said once, in the status line.
  const said = useRef<FocusNotice | null>(null)
  useEffect(() => {
    if (notice === null || notice === said.current) return
    said.current = notice
    announce(noticeText(notice), notice.kind === 'failed' ? 'negative' : 'positive', true)
  }, [announce, notice])

  // The window title carries the time left, and an ending until the next session.
  const base = useRef<string | null>(null)
  const countUp = session?.countUp === true
  const clock =
    progress === null ? null : clockText(countUp ? progress.elapsedMs : progress.remainingMs)
  useEffect(() => {
    base.current ??= document.title
    const title = base.current
    if (clock !== null) document.title = `${paused ? text.pausedTitle : clock} · ${title}`
    else if (notice?.kind === 'recorded' && notice.completed) {
      document.title = `${text.doneTitle} · ${title}`
    } else document.title = title
  }, [clock, notice, paused])
  useEffect(
    () => () => {
      if (base.current !== null) document.title = base.current
    },
    [],
  )

  // Opening the panel to start: what the focused pane shows becomes the proposed subject.
  useEffect(() => {
    if (!open || running) return
    let alive = true
    topic().then(
      (found) => {
        if (alive) {
          setNext(found)
          setWithTopic(true)
        }
      },
      () => {
        if (alive) setNext(null)
      },
    )
    return () => {
      alive = false
    }
  }, [open, running, topic])

  const act = (work: () => Promise<void>) => {
    setBusy(true)
    work()
      .catch(() => {
        announce(text.failed, 'negative')
      })
      .finally(() => {
        setBusy(false)
      })
  }
  const start = (length: number | 'count-up') => {
    act(async () => {
      const subject = withTopic && next !== null ? next.subject : undefined
      if (length === 'count-up') {
        await controller.start(FOCUS_DEFAULT_MIN * 60_000, subject, { countUp: true })
      } else await controller.start(clampMinutes(length) * 60_000, subject)
      setOpen(false)
    })
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setTip(false)
        if (!next) returning.current = true
      }}
    >
      <Tooltip
        content={text.short}
        open={tip}
        onOpenChange={(next) => {
          const folded = (nameShown.current?.getBoundingClientRect().width ?? 0) <= 1
          setTip(next && clock === null && folded && !open && !returning.current)
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="focus-trigger"
            data-running={running || undefined}
            data-paused={paused || undefined}
            aria-label={
              clock === null
                ? text.open
                : countUp
                  ? paused
                    ? text.pausedCountingLabel(clock)
                    : text.countingLabel(clock)
                  : paused
                    ? text.pausedLabel(clock)
                    : text.runningLabel(clock)
            }
            onPointerEnter={() => {
              returning.current = false
            }}
            onBlur={() => {
              returning.current = false
            }}
          >
            <Timer aria-hidden="true" />
            {clock === null ? (
              <span ref={nameShown} className="focus-trigger-label">
                {text.short}
              </span>
            ) : (
              <span className="focus-trigger-clock">
                {paused ? `${text.pausedShort} ` : null}
                <span className="ui-mono">{clock}</span>
              </span>
            )}
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent label={text.title} className="focus-panel">
        {session !== null && progress !== null ? (
          <div className="focus-running">
            <p className="focus-kicker">
              {paused ? text.paused : countUp ? text.counting : text.running}
            </p>
            <p className="focus-clock" aria-live="off">
              {clockText(countUp ? progress.elapsedMs : progress.remainingMs)}
            </p>
            <p className="focus-quiet">
              {countUp ? text.noEnd : text.ofPlanned(Math.round(session.plannedMs / 60_000))}
            </p>
            {session.subject === undefined ? (
              <p className="focus-quiet">{text.noSubject}</p>
            ) : (
              <p className="focus-subject">
                <span>{text.about(labelOf(session.subject))}</span>
                <button
                  type="button"
                  className="focus-icon"
                  aria-label={text.clearSubject}
                  title={text.clearSubject}
                  onClick={() => {
                    act(() => controller.setSubject(null))
                  }}
                >
                  <X aria-hidden="true" />
                </button>
              </p>
            )}
            <div className="focus-actions">
              {paused ? (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Play />}
                  busy={busy}
                  onClick={() => {
                    act(() => controller.resume())
                  }}
                >
                  {text.resume}
                </Button>
              ) : (
                <Button
                  size="sm"
                  icon={<Pause />}
                  busy={busy}
                  onClick={() => {
                    act(() => controller.pause())
                  }}
                >
                  {text.pause}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                icon={<Square />}
                disabled={busy}
                onClick={() => {
                  act(() => controller.stop())
                }}
              >
                {text.stop}
              </Button>
            </div>
          </div>
        ) : (
          <div className="focus-start">
            <p className="focus-kicker">{text.title}</p>
            {notice === null ? null : <p className="focus-quiet">{noticeText(notice)}</p>}
            <div className="focus-presets" role="group" aria-label={text.presets}>
              {FOCUS_PRESETS_MIN.map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    start(preset)
                  }}
                >
                  {text.minutes(preset)}
                </Button>
              ))}
              <Button
                size="sm"
                icon={<ArrowUpFromDot />}
                disabled={busy}
                onClick={() => {
                  start('count-up')
                }}
              >
                {text.countUp}
              </Button>
            </div>
            <form
              className="focus-custom"
              onSubmit={(event) => {
                event.preventDefault()
                start(Number(minutes))
              }}
            >
              <label htmlFor={`${id}-minutes`}>{text.custom}</label>
              <input
                id={`${id}-minutes`}
                className="focus-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={240}
                value={minutes}
                onChange={(event) => {
                  setMinutes(event.target.value)
                }}
              />
              <Button size="sm" variant="primary" type="submit" icon={<Play />} busy={busy}>
                {text.start}
              </Button>
            </form>
            {next === null ? (
              <p className="focus-quiet">{text.noTopic}</p>
            ) : (
              <label className="focus-topic">
                <input
                  type="checkbox"
                  checked={withTopic}
                  onChange={(event) => {
                    setWithTopic(event.target.checked)
                  }}
                />
                <span>{text.about(next.label)}</span>
              </label>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
