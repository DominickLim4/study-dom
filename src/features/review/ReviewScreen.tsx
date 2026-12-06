import { ExternalLink, ImageOff } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import { useDeckImage } from '@/session/decks'
import { Button, InlineMarkdown, Kbd, Notice, Spinner } from '@/ui'
import { playEntrance } from '@/ui/motion'
import { Switch } from '@/ui/Switch'
import {
  REVIEW_RATINGS,
  dirname,
  type DeckMedia,
  type RecordResult,
  type ReviewInput,
  type ReviewQueue,
  type ReviewRating,
  type VaultIndex,
} from '@/vault'
import { mixQueue, sourceOf, type ProblemFacets } from './mix'
import {
  continuePractice,
  finish,
  nextDueDay,
  nothingToReview,
  rate,
  reveal,
  skip,
  startSession,
  summary,
  todayCounts,
  withQueue,
  type LooseItem,
  type SessionState,
} from './session'
import { sessionStore, useReviewQueue, useSessionState } from './store'
import { countText, durationText, intervalText, reviewStrings as text } from './strings'
import './review.css'

/** How long to wait for a rating to reach the queue before going on with the queue as it is. */
const SETTLE_TIMEOUT_MS = 4000

export interface ReviewScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  vaultId: string
  /** Start a session as soon as the queue is read (the "Começar revisão" command). */
  autoStart: boolean
  /** Called once an automatic start was handled (the app drops it from the address). */
  onAutoStarted: () => void
  /** Records a card's rating as of `at` through the device's outbox. */
  recordReview: (input: ReviewInput, at: Date) => Promise<RecordResult>
  /** Opens a note in the pane beside this one. */
  openSource: (path: VaultPath) => void
  /** Opens the note a link between notes in a card points to, from note `from`, beside this one. */
  openLink: (target: string, from: VaultPath) => void
  /** Opens a problem's workspace in the pane beside this one. */
  openProblem: (dir: VaultPath) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** "Misturar assuntos", kept on this device by the app; without it the option is not offered. */
  mix?: { on: boolean; onChange: (on: boolean) => void }
  /**
   * The loose activities a mixed session adds (quizzes of lessons done) and how to draw one; given
   * by the app, which owns the lessons' activities.
   */
  loose?: { load: () => Promise<LooseItem[]>; render: (item: LooseItem) => ReactNode }
}

const NO_FACETS: ReadonlyMap<string, ProblemFacets> = new Map()
const readNoFacets = () => Promise.resolve(NO_FACETS)
/** Each problem's patterns and topics by folder: what a problem's source is, when mixing. */
const readFacets = (index: VaultIndex): Promise<ReadonlyMap<string, ProblemFacets>> =>
  index
    .problems()
    .then(
      (problems) =>
        new Map(
          problems.map((item) => [item.dir, { patterns: item.patterns, topics: item.topics }]),
        ),
    )

/**
 * A card side's image, read from the folder of the note (or pack) the card comes from and shown as
 * an <img> from an object URL; never as markup. A problem takes its place, in words.
 */
function CardImage({ from, media, alt }: { from: VaultPath; media: DeckMedia; alt: string }) {
  const image = useDeckImage(dirname(from), media.problem === undefined ? media.ref : null)
  if (media.problem !== undefined || image.status === 'problem' || image.status === 'error') {
    return (
      <p className="rev-image" data-state="problem">
        <ImageOff aria-hidden="true" />
        {text.session.imageProblem}
      </p>
    )
  }
  if (image.status === 'loading') {
    return (
      <p className="rev-image" data-state="loading">
        <Spinner size={14} label={text.session.imageLoading} />
      </p>
    )
  }
  return (
    <p className="rev-image">
      <img src={image.url} alt={alt} draggable={false} />
    </p>
  )
}

function isControl(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(target.tagName))
  )
}

/**
 * Revisão: what there is today, then a session driven by the keyboard (one card at a time), then a
 * short summary. The queue comes from the index with each item's four previews; this screen
 * schedules nothing, and each rating is an event in the log.
 */
export function ReviewScreen(props: ReviewScreenProps) {
  const { vaultId, autoStart, onAutoStarted, headingRef } = props
  const store = sessionStore(vaultId)
  const state = useSessionState(store)
  const { queue, refresh } = useReviewQueue()
  const ready = queue.status === 'ready' ? queue.value : null
  const mixOn = props.mix?.on === true
  const loose = props.loose
  const facetsData = useIndexData(mixOn ? readFacets : readNoFacets)
  const facets = facetsData.status === 'ready' ? facetsData.value : NO_FACETS
  /** The queue as the session takes it: mixed away from what is (or was last) on screen. */
  const feed = useCallback(
    (reading: ReviewQueue, state: SessionState | null): ReviewQueue => {
      if (!mixOn) return reading
      const shown = state?.current ?? state?.last ?? null
      return mixQueue(reading, facets, shown === null ? null : sourceOf(shown, facets))
    },
    [facets, mixOn],
  )
  const [preparing, setPreparing] = useState(false)

  // Every new reading of the queue goes to the session.
  useEffect(() => {
    if (ready !== null) {
      store.update((current) => withQueue(current, feed(ready, current), Date.now()))
    }
  }, [feed, ready, store])

  // A rating that does not reach the queue in time: go on with the queue as it is.
  const phase = state?.phase
  useEffect(() => {
    if (phase !== 'loading') return
    const timer = setTimeout(() => {
      store.update((current) => withQueue(current, current.queue, Date.now(), { final: true }))
    }, SETTLE_TIMEOUT_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [phase, store])

  /** The loose activities of a mixed session; none for a plain one. */
  const loadPractice = useCallback(
    (): Promise<LooseItem[]> =>
      mixOn && loose !== undefined ? loose.load().catch(() => []) : Promise.resolve([]),
    [loose, mixOn],
  )
  const begin = useCallback(
    (practice: LooseItem[]) => {
      if (ready === null) return
      // Started meanwhile (the activities took a moment): the session in hand stays.
      const current = store.get()
      if (current !== null && current.phase !== 'done') return
      store.set(startSession(feed(ready, null), Date.now(), practice))
    },
    [feed, ready, store],
  )
  const start = useCallback(() => {
    setPreparing(true)
    void loadPractice().then((practice) => {
      setPreparing(false)
      begin(practice)
    })
  }, [begin, loadPractice])

  useEffect(() => {
    if (!autoStart || ready === null) return
    if (store.get()?.phase !== 'done' && store.get() !== null) {
      onAutoStarted()
      return
    }
    if (!nothingToReview(ready, Date.now())) void loadPractice().then(begin)
    onAutoStarted()
  }, [autoStart, begin, loadPractice, onAutoStarted, ready, store])

  if (state !== null && state.phase !== 'done') {
    return <Session {...props} state={state} update={store.update} refresh={refresh} />
  }
  if (state !== null && state.phase === 'done') {
    return (
      <Summary
        state={state}
        headingRef={headingRef}
        onBack={() => {
          store.set(null)
          refresh()
        }}
      />
    )
  }
  return (
    <Before
      headingRef={headingRef}
      queue={queue.status === 'ready' ? queue.value : null}
      failed={queue.status === 'error'}
      onStart={start}
      onRetry={refresh}
      openSource={props.openSource}
      mix={props.mix}
      preparing={preparing}
    />
  )
}

function Before({
  headingRef,
  queue,
  failed,
  onStart,
  onRetry,
  openSource,
  mix,
  preparing,
}: {
  headingRef?: Ref<HTMLHeadingElement> | undefined
  queue: ReviewQueue | null
  failed: boolean
  onStart: () => void
  onRetry: () => void
  openSource: (path: VaultPath) => void
  mix: ReviewScreenProps['mix']
  preparing: boolean
}) {
  const empty = queue === null ? true : nothingToReview(queue, Date.parse(queue.now))
  const counts = queue === null ? null : todayCounts(queue)
  const later = queue === null ? 0 : queue.due.length
  const next = queue === null ? null : nextDueDay(queue)

  return (
    <div
      className="rev rev-before"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !isControl(event.target) && !empty && !preparing) {
          event.preventDefault()
          onStart()
        }
      }}
    >
      <h1 ref={headingRef} tabIndex={-1} className="rev-title">
        {text.title}
      </h1>
      {queue === null ? (
        failed ? (
          <div className="rev-state" role="alert">
            <p>{text.loadError}</p>
            <Button size="sm" onClick={onRetry}>
              {text.retry}
            </Button>
          </div>
        ) : (
          <p className="rev-state" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        )
      ) : (
        <>
          <dl className="rev-counts" data-stagger="" data-tour="review-counts">
            <div>
              <dt>{text.due}</dt>
              <dd>{counts?.due ?? 0}</dd>
            </div>
            <div>
              <dt>{text.fresh}</dt>
              <dd>{counts?.fresh ?? 0}</dd>
            </div>
            <div>
              <dt>{text.doneToday}</dt>
              <dd>{counts?.done ?? 0}</dd>
            </div>
          </dl>
          {empty ? (
            <div className="rev-empty" data-tour="review-start">
              <p>{text.nothingToday}</p>
              {later > 0 ? <p className="rev-quiet">{text.laterToday(later)}</p> : null}
              {next !== null ? (
                <p className="rev-quiet">{text.nextDay(next.date, next.due)}</p>
              ) : later === 0 ? (
                <p className="rev-quiet">{text.noneSoon}</p>
              ) : null}
            </div>
          ) : (
            <div className="rev-start" data-tour="review-start">
              <Button
                variant="primary"
                onClick={onStart}
                aria-keyshortcuts="Enter"
                busy={preparing}
              >
                {text.start}
              </Button>
              <span className="rev-quiet">
                <Kbd>{text.startHint}</Kbd>
              </span>
              {preparing ? (
                <span className="rev-quiet" role="status">
                  {text.mixLoading}
                </span>
              ) : null}
            </div>
          )}
          {mix === undefined ? null : (
            <div className="rev-mix">
              <Switch
                checked={mix.on}
                onCheckedChange={mix.onChange}
                label={text.mix}
                description={text.mixHint}
              />
            </div>
          )}
          {queue.duplicates.length > 0 || queue.broken.length > 0 ? (
            <div className="rev-issues">
              {queue.duplicates.length > 0 ? (
                <Notice tone="neutral" title={text.duplicates(queue.duplicates.length)}>
                  <ul>
                    {queue.duplicates.map((dup) => (
                      <li key={dup.id}>
                        <code>{dup.id}</code>:{' '}
                        {dup.sources.map((source, index) => (
                          <span key={`${source.path}:${String(source.line)}`}>
                            {index === 0 ? '' : ', '}
                            <button
                              type="button"
                              className="rev-link"
                              onClick={() => {
                                openSource(source.path)
                              }}
                            >
                              {text.at(source.title, source.line)}
                            </button>
                          </span>
                        ))}
                      </li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {queue.broken.length > 0 ? (
                <Notice tone="warning" title={text.broken(queue.broken.length)}>
                  <ul>
                    {queue.broken.map((block) => (
                      <li key={`${block.path}:${String(block.line)}`}>
                        <button
                          type="button"
                          className="rev-link"
                          onClick={() => {
                            openSource(block.path)
                          }}
                        >
                          {text.at(block.title, block.line)}
                        </button>
                        <span className="rev-quiet"> · {block.message}</span>
                      </li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function Session({
  state,
  update,
  refresh,
  headingRef,
  recordReview,
  openSource,
  openProblem,
  openLink,
  announce,
  loose,
}: ReviewScreenProps & {
  state: SessionState
  update: (change: (state: SessionState) => SessionState) => void
  refresh: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const item = state.current
  const left =
    [...state.queue.due, ...state.queue.fresh].filter(
      (other) => other.key !== item?.key && !state.skipped.includes(other.key),
    ).length + state.practice.length
  const shownKey = item?.key ?? state.loose?.key

  // The keys go to the session wherever the focus is inside it.
  useEffect(() => {
    const element = root.current
    if (element !== null && !element.contains(document.activeElement)) element.focus()
  }, [shownKey])

  // Each card comes in from the side, as the flashcards' do; the article itself stays (its live
  // region keeps announcing), only its look moves.
  const card = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    playEntrance(card.current, 'card')
  }, [shownKey])

  const rateWith = (rating: ReviewRating) => {
    const current = state.current
    if (state.phase !== 'back' || current === null) return
    const at = new Date()
    update((now) => rate(now, rating, at.toISOString(), at.getTime()))
    recordReview({ item: current.id, kind: 'card', rating }, at).then(
      (result) => {
        if (result.status === 'failed') announce(text.session.recordFailed, 'negative')
        else if (result.status === 'queued') announce(text.session.queued)
        refresh()
      },
      () => {
        announce(text.session.recordFailed, 'negative')
        refresh()
      },
    )
  }
  const source = item?.card?.sources[0] ?? null
  const linkProps =
    source === null
      ? {}
      : {
          onOpenLink: (target: string) => {
            openLink(target, source.path)
          },
        }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const onControl = isControl(event.target)
    const key = event.key
    if (key === 'Escape') {
      event.preventDefault()
      update((now) => finish(now, Date.now()))
      return
    }
    if (state.phase === 'practice' && key === 'Enter' && !onControl) {
      event.preventDefault()
      update((now) => continuePractice(now, Date.now()))
      return
    }
    if (state.phase === 'front' && (key === ' ' || key === 'Enter') && !onControl) {
      event.preventDefault()
      update(reveal)
      return
    }
    if (state.phase === 'back' && ['1', '2', '3', '4'].includes(key)) {
      event.preventDefault()
      rateWith(Number(key) as ReviewRating)
      return
    }
    if ((key === 'f' || key === 'F') && source !== null) {
      event.preventDefault()
      openSource(source.path)
      return
    }
    if (state.phase === 'problem' && item?.problem !== undefined) {
      if (key === 'Enter' && !onControl) {
        event.preventDefault()
        openProblem(item.problem.dir)
      } else if (key === 'p' || key === 'P') {
        event.preventDefault()
        update((now) => skip(now, Date.now()))
      }
    }
  }

  return (
    <div
      ref={root}
      className="rev rev-session"
      tabIndex={-1}
      role="region"
      aria-label={text.session.label}
      onKeyDown={onKeyDown}
    >
      <header className="rev-session-head">
        <h1 ref={headingRef} tabIndex={-1} className="ui-visually-hidden">
          {text.title}
        </h1>
        <p className="rev-progress" aria-live="polite">
          {text.session.progress(state.reviewed + state.problemsDone, left)}
        </p>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            update((now) => finish(now, Date.now()))
          }}
        >
          {text.session.end} <Kbd>{text.session.endKey}</Kbd>
        </Button>
      </header>

      {state.phase === 'practice' && state.loose !== null ? (
        <article ref={card} className="rev-card" data-kind="practice">
          <p className="rev-kind">
            {text.session.practice} ·{' '}
            {text.session.practiceFrom(state.loose.lesson, state.loose.course)}
          </p>
          <p className="rev-quiet">{text.session.practiceHint}</p>
          <div className="rev-practice">{loose?.render(state.loose)}</div>
          <div className="rev-actions">
            <Button
              aria-keyshortcuts="Enter"
              onClick={() => {
                update((now) => continuePractice(now, Date.now()))
              }}
            >
              {text.session.continue}
            </Button>
          </div>
        </article>
      ) : item === null ? (
        <p className="rev-state" role="status">
          <Spinner size={14} label={null} />
          {text.session.waiting}
        </p>
      ) : item.kind === 'problem' && item.problem !== undefined ? (
        <article ref={card} className="rev-card" data-kind="problem">
          <p className="rev-kind">{text.session.problem}</p>
          <p className="rev-front">{item.problem.title}</p>
          <p className="rev-quiet">{text.session.problemHint}</p>
          <div className="rev-actions">
            <Button
              variant="primary"
              icon={<ExternalLink />}
              aria-keyshortcuts="Enter"
              onClick={() => {
                if (item.problem !== undefined) openProblem(item.problem.dir)
              }}
            >
              {text.session.openProblem}
            </Button>
            <Button
              variant="ghost"
              aria-keyshortcuts="P"
              onClick={() => {
                update((now) => skip(now, Date.now()))
              }}
            >
              {text.session.skipProblem} <Kbd>{text.session.skipKey}</Kbd>
            </Button>
          </div>
        </article>
      ) : (
        <article ref={card} className="rev-card" data-kind="card" aria-live="polite">
          <p className="rev-kind">
            {text.session.card}
            {source === null ? null : (
              <>
                {' · '}
                <button
                  type="button"
                  className="rev-link"
                  aria-keyshortcuts="F"
                  title={text.session.openSource}
                  onClick={() => {
                    openSource(source.path)
                  }}
                >
                  {text.session.from(source.title)}
                </button>
              </>
            )}
          </p>
          {source !== null && item.card?.frontImage !== undefined ? (
            <CardImage
              from={source.path}
              media={item.card.frontImage}
              alt={item.card.front.trim() === '' ? text.session.frontImage : item.card.front}
            />
          ) : null}
          {item.card?.front.trim() === '' && item.card.frontImage !== undefined ? null : (
            <p className="rev-front">
              <InlineMarkdown text={item.card?.front ?? ''} {...linkProps} />
            </p>
          )}
          {state.phase === 'back' ? (
            <div className="rev-back" data-panel-in="">
              <p className="rev-kind">{text.session.answer}</p>
              {source !== null && item.card?.backImage !== undefined ? (
                <CardImage
                  from={source.path}
                  media={item.card.backImage}
                  alt={item.card.back.trim() === '' ? text.session.backImage : item.card.back}
                />
              ) : null}
              {item.card?.back.trim() === '' && item.card.backImage !== undefined ? null : (
                <p>
                  <InlineMarkdown text={item.card?.back ?? ''} {...linkProps} />
                </p>
              )}
            </div>
          ) : null}
          {(item.card?.sources.length ?? 0) > 1 ? (
            <p className="rev-quiet">{text.session.sources(item.card?.sources.length ?? 0)}</p>
          ) : null}
          {state.currentGone ? <p className="rev-quiet">{text.session.gone}</p> : null}
          <div className="rev-actions">
            {state.phase === 'front' ? (
              <Button
                variant="primary"
                aria-keyshortcuts="Space"
                onClick={() => {
                  update(reveal)
                }}
              >
                {text.session.show} <Kbd>{text.session.showKey}</Kbd>
              </Button>
            ) : (
              <div
                className="rev-ratings"
                role="group"
                aria-label={text.summary.byRating}
                data-stagger=""
              >
                {REVIEW_RATINGS.map((rating) => {
                  const preview = item.preview.find((entry) => entry.rating === rating)
                  const interval = preview === undefined ? '' : intervalText(preview.interval)
                  const name = text.session.ratings[rating]
                  return (
                    <button
                      key={rating}
                      type="button"
                      className="rev-rating ui-press"
                      data-rating={rating}
                      aria-keyshortcuts={String(rating)}
                      onClick={() => {
                        rateWith(rating)
                      }}
                    >
                      <span className="rev-rating-name">
                        <Kbd>{String(rating)}</Kbd> {name}
                      </span>
                      <span className="rev-rating-interval">
                        {text.session.ratingInterval(interval)}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </article>
      )}
      <p className="rev-quiet rev-keys">
        {state.phase === 'practice'
          ? text.session.practiceKeys
          : item?.kind === 'problem'
            ? text.session.problemKeys
            : text.session.keys}
      </p>
    </div>
  )
}

function Summary({
  state,
  headingRef,
  onBack,
}: {
  state: SessionState
  headingRef?: Ref<HTMLHeadingElement> | undefined
  onBack: () => void
}) {
  const done = summary(state, state.endedAt ?? state.startedAt)
  const byRating = REVIEW_RATINGS.map(
    (rating) => `${text.session.ratings[rating]} ${String(done.byRating[rating])}`,
  ).join(' · ')
  return (
    <div className="rev rev-summary">
      <h1 ref={headingRef} tabIndex={-1} className="rev-title" data-rise="">
        {text.summary.title}
      </h1>
      <dl
        className="rev-summary-list"
        data-stagger=""
        style={{ '--stagger-from': '80ms' } as CSSProperties}
      >
        <div>
          <dt>{text.summary.reviewed}</dt>
          <dd>{countText(done.reviewed, 'cartão', 'cartões')}</dd>
        </div>
        {done.reviewed > 0 ? (
          <div>
            <dt>{text.summary.byRating}</dt>
            <dd>{byRating}</dd>
          </div>
        ) : null}
        {done.problemsDone > 0 ? (
          <div>
            <dt>{text.summary.problems}</dt>
            <dd>{done.problemsDone}</dd>
          </div>
        ) : null}
        {done.practiced > 0 ? (
          <div>
            <dt>{text.summary.practiced}</dt>
            <dd>{countText(done.practiced, 'pergunta', 'perguntas')}</dd>
          </div>
        ) : null}
        <div>
          <dt>{text.summary.time}</dt>
          <dd>{durationText(done.durationMs)}</dd>
        </div>
        <div>
          <dt>{text.summary.remaining}</dt>
          <dd>{countText(done.remaining, 'item', 'itens')}</dd>
        </div>
      </dl>
      <div className="rev-start">
        <Button onClick={onBack} autoFocus>
          {text.summary.back}
        </Button>
      </div>
    </div>
  )
}
