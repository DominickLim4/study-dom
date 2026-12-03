import { Check, Pause, Play, RotateCcw, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { Button, ConfirmDialog, Kbd } from '@/ui'
import {
  answerDeckCard,
  currentDeckCard,
  startDeckSession,
  summarizeDeckSession,
  type DeckAnswer,
  type DeckDetail,
  type DeckStudyMode,
  type DeckStudyOrder,
  type DeckStudySession,
  type IndexedDeckCard,
} from '@/vault'
import { CardSide, FlipCard } from './card-face'
import { plainText } from './data'
import { hueStyle } from './pack-art'
import type { DecksServices } from './services'
import { count, decksStrings as text, durationText } from './strings'
import {
  isRunning,
  pauseTimer,
  resumeTimer,
  secondsShown,
  startTimer,
  timeLeft,
  type CardTimer,
} from './timer'

const s = text.study

/** How often the countdown's digits are brought up to date. */
const TICK_MS = 200
/** The one warning the countdown says aloud. */
const WARN_AT_MS = 5000

export interface StudyPlan {
  mode: DeckStudyMode
  order: DeckStudyOrder
  /** Seconds per card; 0 for no timer. */
  timer: number
  /** Only these card ids ("Revisar os que errei"). */
  only?: readonly string[]
}

export interface StudySessionProps {
  deck: DeckDetail
  plan: StudyPlan
  services: DecksServices
  headingRef?: Ref<HTMLHeadingElement>
  /** Back to the pack's screen. */
  onExit: () => void
}

/** A clock that only moves forward, for the timer. */
const monotonic = (): number => performance.now()
/** Now, in ms since the epoch, for the session's length. */
const wallClock = (): number => Date.now()

/** Makes the live region's words new, so the same words are read again. */
const MARK = String.fromCharCode(0x200b)

interface Turn {
  flipped: boolean
  /** The card turned over because the time ran out (no answer is given for it). */
  timedOut: boolean
  timer: CardTimer | null
}

function newTurn(plan: StudyPlan): Turn {
  return {
    flipped: false,
    timedOut: false,
    timer: plan.timer > 0 ? startTimer(plan.timer, monotonic()) : null,
  }
}

/** What is said when a card comes up: its place and its front (and the timer, on the first). */
function cardWords(session: DeckStudySession, plan: StudyPlan): string {
  const card = currentDeckCard(session)
  if (card === null) return ''
  const intro = session.position === 0 && plan.timer > 0 ? `${s.announce.timerOn(plan.timer)} ` : ''
  return `${intro}${s.announce.card(session.position + 1, session.cards.length, sideWords(card.front))}`
}

function isControl(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(target.tagName))
  )
}

function sideWords(words: string): string {
  const plain = plainText(words)
  return plain === '' ? s.announce.imageOnly : plain
}

function start(deck: DeckDetail, plan: StudyPlan): DeckStudySession {
  return startDeckSession(deck, {
    mode: plan.mode,
    order: plan.order,
    ...(plan.only === undefined ? {} : { only: plan.only }),
  })
}

/** The countdown: a ring that empties over the card's time, and the seconds left as digits. */
function TimerRing({ timer, now, cardKey }: { timer: CardTimer; now: number; cardKey: string }) {
  const seconds = secondsShown(timer, now)
  const running = isRunning(timer)
  // The ring's animation starts where the time stood when the timer last started (a negative
  // delay), and is made again on each pause and resume, so it never drifts from the digits.
  const style = {
    '--ring-duration': `${String(timer.duration)}ms`,
    '--ring-delay': `${String(timer.left - timer.duration)}ms`,
  } as CSSProperties
  return (
    <div
      className="dk-ring"
      data-running={running || undefined}
      data-low={seconds <= 5 || undefined}
      role="timer"
      aria-label={s.timerLabel}
      aria-live="off"
    >
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle className="dk-ring-track" cx="24" cy="24" r="20" />
        <circle
          key={`${cardKey}-${String(timer.since)}`}
          className="dk-ring-left"
          cx="24"
          cy="24"
          r="20"
          pathLength={100}
          style={style}
        />
      </svg>
      <span className="dk-ring-digits" aria-hidden="true">
        {seconds}
      </span>
      <span className="ui-visually-hidden">{s.timerValue(seconds)}</span>
    </div>
  )
}

/**
 * Studying a pack, one big card at a time: turn it over (Space), then "Errei" (1) or "Acertei"
 * (2), each recorded as the card's review. A card missed comes back once at the end. With a timer,
 * the card turns over by itself when the time runs out and waits for the answer; the timer pauses
 * with P and never takes the keyboard. Ends with a summary.
 */
export function StudySession({
  deck,
  plan: firstPlan,
  services,
  headingRef,
  onExit,
}: StudySessionProps) {
  const [plan, setPlan] = useState(firstPlan)
  const [session, setSession] = useState(() => start(deck, firstPlan))
  const [clock, setClock] = useState(() => ({
    startedAt: Date.now(),
    endedAt: null as number | null,
  }))
  const [turn, setTurn] = useState(() => newTurn(firstPlan))
  const [now, setNow] = useState(() => monotonic())
  const [said, setSaid] = useState(() => cardWords(session, firstPlan))
  const [leaving, setLeaving] = useState(false)
  const warned = useRef(false)
  const root = useRef<HTMLDivElement>(null)

  const card = currentDeckCard(session)
  const summary = summarizeDeckSession(session)
  const done = card === null
  const total = session.cards.length
  const position = session.position
  const { flipped, timedOut, timer } = turn

  const say = useCallback((words: string) => {
    // A new string each time, so the same words are read again.
    setSaid((last) => (last.endsWith(MARK) ? words : `${words}${MARK}`))
  }, [])

  // Each new card takes the keys, wherever the focus was.
  useEffect(() => {
    root.current?.focus()
  }, [position, session.cards])

  /** The next card's turn: face down, its own timer, and its front said aloud. */
  const nextTurn = (next: DeckStudySession, nextPlan: StudyPlan) => {
    warned.current = false
    setNow(monotonic())
    setTurn(newTurn(nextPlan))
    if (currentDeckCard(next) !== null) say(cardWords(next, nextPlan))
  }

  const flip = useCallback(
    (byTimer: boolean) => {
      if (card === null || flipped) return
      setTurn({ flipped: true, timedOut: byTimer, timer: null })
      say(
        byTimer
          ? `${s.announce.timeUp} ${s.announce.back(sideWords(card.back))}`
          : s.announce.back(sideWords(card.back)),
      )
      root.current?.focus()
    },
    [card, flipped, say],
  )

  // The countdown: digits brought up to date a few times a second; one spoken warning; at zero
  // the card turns over and waits for the answer.
  useEffect(() => {
    if (timer === null || !isRunning(timer)) return
    const tick = window.setInterval(() => {
      const at = monotonic()
      setNow(at)
      const left = timeLeft(timer, at)
      if (left <= 0) {
        window.clearInterval(tick)
        flip(true)
      } else if (left <= WARN_AT_MS && !warned.current && timer.duration > WARN_AT_MS) {
        warned.current = true
        say(s.announce.fiveLeft)
      }
    }, TICK_MS)
    return () => {
      window.clearInterval(tick)
    }
  }, [timer, flip, say])

  const togglePause = () => {
    if (timer === null) return
    const at = monotonic()
    setNow(at)
    if (isRunning(timer)) {
      setTurn({ ...turn, timer: pauseTimer(timer, at) })
      say(s.announce.paused)
    } else {
      setTurn({ ...turn, timer: resumeTimer(timer, at) })
      say(s.announce.resumed)
    }
  }

  const answer = (choice: DeckAnswer) => {
    if (!flipped) return
    const at = new Date()
    const step = answerDeckCard(session, choice, at)
    if (step === null) return
    setSession(step.session)
    nextTurn(step.session, plan)
    if (currentDeckCard(step.session) === null) {
      setClock((current) => ({ ...current, endedAt: at.getTime() }))
    }
    services.recordReview(step.review, at).then(
      (result) => {
        if (result.status === 'failed') services.announce(s.recordFailed, 'negative')
      },
      () => {
        services.announce(s.recordFailed, 'negative')
      },
    )
  }

  const restart = (next: StudyPlan) => {
    const fresh = start(deck, next)
    setPlan(next)
    setSession(fresh)
    setClock({ startedAt: wallClock(), endedAt: null })
    nextTurn(fresh, next)
  }

  const leave = () => {
    if (!done && session.results.length > 0) setLeaving(true)
    else onExit()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || leaving) return
    const onControl = isControl(event.target)
    const key = event.key
    if (key === 'Escape') {
      event.preventDefault()
      leave()
      return
    }
    if (done) return
    if (!flipped && (key === ' ' || key === 'Enter') && !onControl) {
      event.preventDefault()
      flip(false)
      return
    }
    if (flipped && (key === '1' || key === '2')) {
      event.preventDefault()
      answer(key === '1' ? 'wrong' : 'right')
      return
    }
    if ((key === 'p' || key === 'P') && timer !== null) {
      event.preventDefault()
      togglePause()
    }
  }

  const hue = hueStyle(deck)

  if (done) {
    const missed = summary.missed
    const title = summary.answered === 0 ? s.summaryEnded : s.summaryTitle
    return (
      <div className="dk dk-study dk-summary" style={hue} onKeyDown={onKeyDown}>
        <h1 ref={headingRef} tabIndex={-1} className="dk-title">
          {total === 0 ? s.empty : title}
        </h1>
        {total === 0 ? null : (
          <dl className="dk-summary-list">
            <div data-tone="positive">
              <dt>{s.summaryRight}</dt>
              <dd>{summary.right}</dd>
            </div>
            <div data-tone="negative">
              <dt>{s.summaryWrong}</dt>
              <dd>{summary.wrong}</dd>
            </div>
            <div>
              <dt>{s.summaryCards}</dt>
              <dd>{count(summary.total, 'cartão', 'cartões')}</dd>
            </div>
            <div>
              <dt>{s.summaryTime}</dt>
              <dd>{durationText((clock.endedAt ?? clock.startedAt) - clock.startedAt)}</dd>
            </div>
          </dl>
        )}
        <div className="dk-summary-actions">
          <Button variant="ghost" onClick={onExit}>
            {s.backToPack}
          </Button>
          {missed.length === 0 ? null : (
            <Button
              icon={<RotateCcw />}
              onClick={() => {
                restart({ mode: 'study', order: plan.order, timer: plan.timer, only: missed })
              }}
            >
              {s.reviewMissed(missed.length)}
            </Button>
          )}
          {total === 0 ? null : (
            <Button
              variant="primary"
              autoFocus
              onClick={() => {
                restart({ mode: plan.mode, order: plan.order, timer: plan.timer })
              }}
            >
              {s.studyAgain}
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={root}
      className="dk dk-study"
      style={hue}
      tabIndex={-1}
      role="region"
      aria-label={plan.mode === 'review' ? s.reviewRegion : s.region}
      onKeyDown={onKeyDown}
    >
      <h1 ref={headingRef} tabIndex={-1} className="ui-visually-hidden">
        {deck.title}
      </h1>
      <header className="dk-study-head">
        <Button variant="ghost" size="sm" icon={<X />} onClick={leave}>
          {s.leave} <Kbd>{s.leaveKey}</Kbd>
        </Button>
        <div className="dk-study-progress">
          <p className="dk-study-count">{s.progress(position + 1, total)}</p>
          <div
            className="dk-bar"
            role="progressbar"
            aria-label={s.progressLabel}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={position}
          >
            <span
              className="dk-bar-fill"
              style={{ transform: `scaleX(${String(total === 0 ? 0 : position / total)})` }}
            />
          </div>
          <p className="dk-study-tally">
            <span data-tone="positive">{s.rightCount(rightAnswers(session))}</span>
            <span data-tone="negative">
              {s.wrongCount(session.results.length - rightAnswers(session))}
            </span>
          </p>
        </div>
        <div className="dk-study-timer">
          {timer === null ? null : (
            <>
              <TimerRing
                timer={timer}
                now={now}
                cardKey={`${String(position)}-${String(session.results.length)}`}
              />
              <Button
                variant="ghost"
                size="sm"
                icon={isRunning(timer) ? <Pause /> : <Play />}
                aria-keyshortcuts="P"
                onClick={togglePause}
              >
                {isRunning(timer) ? s.pause : s.resume}
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="dk-study-stage">
        <StudyCard
          key={`${String(position)}-${String(session.cards.length)}`}
          card={card}
          deck={deck}
          flipped={flipped}
          again={position >= session.cards.length - session.requeued.length}
        />
        {timedOut ? (
          <p className="dk-study-note" data-tone="warning">
            {s.timeUp}
          </p>
        ) : timer !== null && !isRunning(timer) ? (
          <p className="dk-study-note">{s.paused}</p>
        ) : null}
      </div>

      <footer className="dk-study-actions">
        {flipped ? (
          <div className="dk-answers" role="group" aria-label={s.back}>
            <Button
              className="dk-answer"
              data-answer="wrong"
              icon={<X />}
              aria-keyshortcuts="1"
              onClick={() => {
                answer('wrong')
              }}
            >
              {s.wrong} <Kbd>1</Kbd>
            </Button>
            <Button
              className="dk-answer"
              data-answer="right"
              variant="primary"
              icon={<Check />}
              aria-keyshortcuts="2"
              onClick={() => {
                answer('right')
              }}
            >
              {s.right} <Kbd>2</Kbd>
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            className="dk-flip-button"
            icon={<RotateCcw />}
            aria-keyshortcuts="Space"
            onClick={() => {
              flip(false)
            }}
          >
            {s.flip} <Kbd>{s.flipKey}</Kbd>
          </Button>
        )}
      </footer>
      <p className="dk-quiet dk-study-keys">{plan.timer > 0 ? s.keys : s.keysNoTimer}</p>
      <p className="ui-visually-hidden" aria-live="polite">
        {said}
      </p>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={s.leaveTitle}
        description={s.leaveText}
        confirmLabel={s.leaveConfirm}
        cancelLabel={s.keepGoing}
        tone="primary"
        onConfirm={() => {
          setLeaving(false)
          onExit()
        }}
      />
    </div>
  )
}

function rightAnswers(session: DeckStudySession): number {
  return session.results.filter((result) => result.answer === 'right').length
}

function StudyCard({
  card,
  deck,
  flipped,
  again,
}: {
  card: IndexedDeckCard
  deck: DeckDetail
  flipped: boolean
  /** The card's second showing, after an "Errei". */
  again: boolean
}) {
  return (
    <div className="dk-study-card">
      {again ? <span className="dk-again">{s.again}</span> : null}
      <FlipCard
        flipped={flipped}
        hue={hueStyle(deck)}
        className="dk-flip-study"
        label={{ front: s.front, back: s.back }}
        front={<CardSide dir={deck.dir} side="front" words={card.front} image={card.frontImage} />}
        back={<CardSide dir={deck.dir} side="back" words={card.back} image={card.backImage} />}
      />
    </div>
  )
}
