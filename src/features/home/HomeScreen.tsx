import { LayoutList, Moon, Play } from 'lucide-react'
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useSession, useSessionSnapshot } from '@/session'
import { Panel, Spinner } from '@/ui'
import { useEntrance } from '@/ui/motion'
import {
  arrangeHomeBlocks,
  shownNoteTitle,
  type ArrangedBlock,
  type NoteListItem,
  type StudyActivity,
  type TaskFacts,
  type TreeEntry,
  type VaultIndex,
} from '@/vault'
import { RetentionLine } from './RetentionLine'
import { FolderCopyNotice } from './FolderCopyNotice'
import {
  closeDayEmphasis,
  defaultBlockOrder,
  homeRows,
  isHomeBlock,
  visibleBlocks,
  withoutHiddenAreas,
  type HomeBlockId,
  type HomeExtraBlock,
} from './blocks'
import { backupReminder, greetingFact, salutation } from './greeting'
import { homeStrings as text } from './strings'
import './home.css'

// "Organizar Início" loads apart: the first page never carries the reorder list.
const HomeArranger = lazy(() =>
  import('./HomeArranger').then((module) => ({ default: module.HomeArranger })),
)

const fullDate = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
const shortDate = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' })

/** The note to continue, and a few more under it. */
const RECENT_LIMIT = 4

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The clock the greeting reads, refreshed each minute so it follows the time of day. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date())
    }, 60_000)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return now
}

function modifiedLabel(mtime: number, now: Date): string {
  const minutes = Math.round((now.getTime() - mtime) / 60_000)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return relative.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 7) return relative.format(-days, 'day')
  return shortDate.format(new Date(mtime))
}

const readTree = (index: VaultIndex): Promise<TreeEntry[]> => index.tree()
const readNotes = (index: VaultIndex): Promise<NoteListItem[]> => index.noteList()
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface HomeScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  /** Today's local date, 'AAAA-MM-DD'. */
  today: string
  /** The tasks counted for today; null until the index has them. */
  taskCounts: TaskFacts | null
  /** Reviews to do today (from the review queue); null until it is read. */
  reviews: number | null
  /** Starts a review session. */
  reviewHref: string
  /** Estudar agora: the guided session (reviews, a problem, the next lesson). */
  studyHref?: string
  /** Today's tasks, tickable in place, or the state standing for them. */
  todayTasks: ReactNode
  /** The quick capture field. */
  capture: ReactNode
  /**
   * Where "Todas as tarefas" leads; null when no part of the app gives the day's tasks: Início is
   * then as with Tarefas hidden (no "Para hoje", no tasks in "Continuar" nor in the greeting).
   */
  tasksHref: string | null
  noteHref: (path: VaultPath) => string
  openNote: (path: VaultPath) => void
  /**
   * Where a note sits as the person's notes name it ("Minhas notas", "estruturas", "Diário"); null
   * for a note that is not theirs (a lesson, a problem's statement, a track), left out of the list.
   */
  notePlace: (path: VaultPath) => string | null
  /** Changes whenever the app wrote to the event log. */
  logVersion?: number
  /** The first steps after the vault was created, under the greeting, while they are wanted. */
  start?: ReactNode
  /**
   * The blocks as kept in the vault's settings (`home.blocks`; null: none chosen), and whether that
   * file could be read; null while it is read (Início shows the default order meanwhile).
   */
  layout?: {
    blocks: readonly { id: string; hidden?: boolean }[] | null
    unreadable: boolean
  } | null
  /** Keeps a new arrangement of every block (shown at once by the host). */
  onArrange?: (blocks: ArrangedBlock[]) => void
  /** "Organizar Início" is open (by its button or by the palette). */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** Opens "Fechar o dia"; without it the block is not offered. */
  onCloseDay?: () => void
  /** Whether today's daily note has a closing; null while it is read. */
  dayClosed?: boolean | null
  /** Says the outcome of an action of Início (the automatic copy) in the app's status line. */
  announce: (message: string, tone: 'positive' | 'negative') => void
  /**
   * The areas hidden from the navigation ('tasks', 'review', 'notes' matter here): their blocks,
   * their part of "Continuar" and their count in the greeting are left out. Their data stays.
   */
  hiddenAreas?: ReadonlySet<string>
  /**
   * Blocks from outside this feature (the modules'), each in a panel with its name, at its order
   * among Início's own (10, 20, …) unless the arrangement says otherwise.
   */
  extraBlocks?: readonly HomeExtraBlock[]
}

const NO_AREAS: ReadonlySet<string> = new Set()
const NO_EXTRA_BLOCKS: readonly HomeExtraBlock[] = []

/** Início: the greeting states today's fact from the tasks; nothing here is invented. */
export function HomeScreen({
  headingRef,
  today,
  taskCounts,
  reviews,
  reviewHref,
  studyHref,
  todayTasks,
  capture,
  tasksHref,
  noteHref,
  openNote,
  notePlace,
  logVersion = 0,
  start,
  layout = null,
  onArrange,
  editing = false,
  onEditingChange,
  onCloseDay,
  dayClosed = null,
  announce,
  hiddenAreas: navHidden = NO_AREAS,
  extraBlocks = NO_EXTRA_BLOCKS,
}: HomeScreenProps) {
  const hidden = useMemo(
    () =>
      tasksHref === null && !navHidden.has('tasks') ? new Set([...navHidden, 'tasks']) : navHidden,
    [navHidden, tasksHref],
  )
  const tasksShown = !hidden.has('tasks')
  const reviewShown = !hidden.has('review')
  const notesShown = !hidden.has('notes')
  const now = useNow()
  // The heading is also where the keyboard goes when the copy line goes away under it.
  const greeting = useRef<HTMLElement>(null)
  const focusHeading = useCallback(() => {
    greeting.current?.querySelector('h1')?.focus()
  }, [])
  const tree = useIndexData(readTree)
  const notes = useIndexData(readNotes)
  // Read again whenever the app wrote to the log (the index does not report every log change).
  const readActivity = useMemo(
    () =>
      (index: VaultIndex): Promise<StudyActivity> =>
        index.activity(new Date().toISOString(), TIME_ZONE),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logVersion],
  )
  const activity = useIndexData(readActivity)
  const files = tree.status === 'ready' ? tree.value.filter((entry) => entry.kind === 'file') : null
  const recent = useMemo(
    () =>
      notes.status === 'ready'
        ? notes.value
            .flatMap((note) => {
              const place = notePlace(note.path)
              return place === null ? [] : [{ note, place }]
            })
            .sort((a, b) => b.note.mtime - a.note.mtime)
            .slice(0, RECENT_LIMIT)
        : [],
    [notes, notePlace],
  )

  const recentEntering = useEntrance(notes.status === 'ready')

  const fact =
    files === null
      ? null
      : files.length === 0
        ? greetingFact(
            { files: 0, tasks: { today: 0, overdue: 0, open: 0, total: 0, nextDue: null } },
            today,
          )
        : (tasksShown && taskCounts === null) || (reviewShown && reviews === null)
          ? null
          : greetingFact(
              {
                files: files.length,
                tasks: tasksShown ? taskCounts : null,
                reviews: reviewShown ? (reviews ?? 0) : 0,
              },
              today,
            )

  const [latest, ...earlier] = recent

  const arranged = useMemo(
    () => arrangeHomeBlocks(layout?.blocks ?? null, defaultBlockOrder(extraBlocks)),
    [layout, extraBlocks],
  )
  const rows = homeRows(withoutHiddenAreas(visibleBlocks(arranged), hidden, extraBlocks))
  // After "Organizar Início" was used, the blocks come back sliding in, not dealt again.
  const [arrangedOnce, setArrangedOnce] = useState(false)
  if (editing && !arrangedOnce) setArrangedOnce(true)
  const arrangeButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(editing)
  useEffect(() => {
    // Leaving "Organizar Início" gives the keyboard back to the button that opened it.
    if (wasEditing.current && !editing) arrangeButton.current?.focus()
    wasEditing.current = editing
  }, [editing])

  const blocks: Record<HomeBlockId, () => ReactNode> = {
    'study-now': () =>
      studyHref === undefined ? null : (
        <p className="home-study-now">
          <a
            className="ui-button ui-press"
            data-variant="secondary"
            data-size="sm"
            href={studyHref}
          >
            <Play aria-hidden="true" />
            <span className="ui-button-label">{text.studyNow}</span>
          </a>
          <span className="home-muted">{text.studyNowHint}</span>
        </p>
      ),
    'first-steps': () => start,
    retention: () =>
      activity.status === 'ready' ? (
        <div className="home-study" data-tour="home-study">
          <RetentionLine activity={activity.value} />
        </div>
      ) : null,
    today: () => (
      <Panel
        title={text.todayTitle}
        className="home-today"
        data-tour="home-today"
        actions={
          <a className="home-link" href={tasksHref ?? undefined}>
            {text.allTasks}
          </a>
        }
      >
        {capture}
        <div className="home-today-list">{todayTasks}</div>
      </Panel>
    ),
    continue: () => (
      <Panel title={text.continueTitle} className="home-continue">
        {reviewShown ? (
          <div className="home-review">
            {reviews === null ? (
              <p className="home-muted" role="status">
                {text.reviewsLoading}
              </p>
            ) : reviews === 0 ? (
              <p className="home-muted">{text.noReviews}</p>
            ) : (
              <>
                <p className="home-review-count">{text.reviewsDue(reviews)}</p>
                <a
                  className="ui-button home-review-start"
                  data-variant="secondary"
                  data-size="sm"
                  href={reviewHref}
                >
                  <span className="ui-button-label">{text.startReview}</span>
                </a>
              </>
            )}
          </div>
        ) : null}

        {notesShown ? (
          <>
            <h3 className="home-continue-heading">{text.recentTitle}</h3>
            {notes.status === 'loading' ? (
              <p className="home-muted" role="status">
                {text.notesLoading}
              </p>
            ) : notes.status === 'error' ? (
              <p className="home-muted">{text.notesFailed}</p>
            ) : latest === undefined ? (
              <p className="home-muted">{text.noNotes}</p>
            ) : (
              <ul className="home-recent-list" data-stagger={recentEntering ? '' : undefined}>
                {[latest, ...earlier].map(({ note, place }, index) => (
                  <li key={note.path}>
                    <a
                      className="home-recent-item"
                      data-latest={index === 0 ? '' : undefined}
                      href={noteHref(note.path)}
                      onClick={(event) => {
                        if (event.button !== 0 || event.metaKey || event.ctrlKey) return
                        if (event.shiftKey) return
                        event.preventDefault()
                        openNote(note.path)
                      }}
                    >
                      <span className="home-recent-title">{shownNoteTitle(note, today)}</span>
                      <span className="home-recent-meta">
                        <span className="home-recent-folder">{place}</span>
                        <span className="ui-num">{modifiedLabel(note.mtime, now)}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </Panel>
    ),
    'close-day': () =>
      onCloseDay === undefined ? null : (
        <CloseDayBlock emphasis={closeDayEmphasis(now)} closed={dayClosed} onOpen={onCloseDay} />
      ),
  }

  return (
    <div className="home">
      <header ref={greeting} className="home-greeting" data-tour="home-greeting">
        <h1 ref={headingRef} tabIndex={-1} data-rise="soft">
          {salutation(now)}
          {fact === null ? null : <> {fact}</>}
        </h1>
        <p className="home-date" data-rise="" style={{ '--i': 3 } as CSSProperties}>
          {capitalize(fullDate.format(now))}
        </p>
        {/* One sentence about copies: the reminder to export waits while the copy asks. */}
        <FolderCopyNotice
          announce={announce}
          onLeave={focusHeading}
          fallback={<BackupReminder now={now} />}
        />
      </header>

      {editing && onArrange !== undefined ? (
        <Suspense
          fallback={
            <p className="home-arrange-state" role="status">
              <Spinner size={14} label={null} />
              {text.arrange.loading}
            </p>
          }
        >
          <HomeArranger
            blocks={arranged}
            extraBlocks={extraBlocks}
            unreadable={layout?.unreadable === true}
            onArrange={onArrange}
            onDone={() => {
              onEditingChange?.(false)
            }}
          />
        </Suspense>
      ) : (
        <>
          <div
            className="home-blocks"
            data-stagger={arrangedOnce ? undefined : ''}
            data-panel-in={arrangedOnce ? '' : undefined}
            style={{ '--stagger-from': '160ms' } as CSSProperties}
          >
            {rows.map((row) => (
              <div
                key={row.join(' ')}
                className="home-row"
                data-pair={row.length === 2 ? '' : undefined}
              >
                {row.map((id) => (
                  <Fragment key={id}>
                    {isHomeBlock(id) ? (
                      blocks[id]()
                    ) : (
                      <ExtraBlock block={extraBlocks.find((block) => block.id === id)} />
                    )}
                  </Fragment>
                ))}
              </div>
            ))}
          </div>
          {rows.length === 0 ? <p className="home-muted">{text.arrange.nothingShown}</p> : null}
          {onArrange === undefined || onEditingChange === undefined ? null : (
            <p className="home-foot">
              <button
                ref={arrangeButton}
                type="button"
                className="home-quiet-action"
                onClick={() => {
                  onEditingChange(true)
                }}
              >
                <LayoutList aria-hidden="true" />
                {text.arrange.open}
              </button>
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** A module's block: a panel with its name, like Início's own, holding what the module draws. */
function ExtraBlock({ block }: { block: HomeExtraBlock | undefined }) {
  if (block === undefined) return null
  return (
    <Panel title={block.label} className="home-module">
      {block.content}
    </Panel>
  )
}

/**
 * "Fechar o dia" on Início: before 18 h a quiet line with the action; from 18 h, a band of its own
 * with a sentence and the button. Once the day was closed, it says so (closing again stays open).
 */
function CloseDayBlock({
  emphasis,
  closed,
  onOpen,
}: {
  emphasis: boolean
  closed: boolean | null
  onOpen: () => void
}) {
  const id = useId()
  const sentence =
    closed === true ? text.closeDay.closed : emphasis ? text.closeDay.evening : text.closeDay.early
  return (
    <section
      className="home-close"
      aria-labelledby={id}
      data-emphasis={emphasis && closed !== true ? '' : undefined}
    >
      <h2 id={id} className="ui-visually-hidden">
        {text.closeDay.title}
      </h2>
      {emphasis && closed !== true ? <Moon className="home-close-icon" aria-hidden="true" /> : null}
      <p className="home-close-text">{sentence}</p>
      <button
        type="button"
        className={emphasis && closed !== true ? 'ui-button ui-press' : 'home-quiet-action'}
        data-variant={emphasis && closed !== true ? 'secondary' : undefined}
        data-size={emphasis && closed !== true ? 'sm' : undefined}
        onClick={onOpen}
      >
        <span className="ui-button-label">{text.closeDay.action}</span>
      </button>
    </section>
  )
}

/** Right after the date, in the greeting's entrance. */
const BACKUP_RISE = { '--i': 4 } as CSSProperties

/**
 * Shown only when the person never made a backup or the last one is more than a week old: one
 * quiet line under the date, with the action in it, so it never competes with the greeting.
 */
function BackupReminder({ now }: { now: Date }) {
  const session = useSession()
  const { lastExportAt, task } = useSessionSnapshot()
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null)
  const reminder = backupReminder(lastExportAt, now)

  if (reminder === null) {
    return outcome?.ok === true ? (
      <p className="home-backup" role="status">
        {outcome.message}
      </p>
    ) : null
  }

  async function run() {
    setOutcome(null)
    const result = await session.exportArchive()
    setOutcome(
      result.ok
        ? { ok: true, message: text.exported(result.fileName) }
        : { ok: false, message: text.exportFailed },
    )
  }

  const busy = task === 'exporting'
  return (
    <p
      className="home-backup"
      data-failed={outcome?.ok === false ? '' : undefined}
      data-rise=""
      style={BACKUP_RISE}
    >
      <span role={outcome?.ok === false ? 'alert' : undefined}>
        {outcome?.ok === false
          ? outcome.message
          : reminder.kind === 'never'
            ? text.backupNever
            : text.backupOld(reminder.days)}
      </span>{' '}
      <button
        type="button"
        className="home-backup-action"
        disabled={task !== null}
        aria-busy={busy || undefined}
        onClick={() => {
          void run()
        }}
      >
        {busy ? text.exporting : text.exportAction}
      </button>
    </p>
  )
}
