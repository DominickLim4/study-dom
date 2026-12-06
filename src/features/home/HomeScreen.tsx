import { Play } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useSession, useSessionSnapshot } from '@/session'
import { Panel } from '@/ui'
import { useEntrance } from '@/ui/motion'
import type { NoteMeta, StudyActivity, TreeEntry, VaultIndex } from '@/vault'
import { RetentionLine } from './RetentionLine'
import { FolderCopyNotice } from './FolderCopyNotice'
import { backupReminder, greetingFact, salutation, type TaskCounts } from './greeting'
import { homeStrings as text } from './strings'
import './home.css'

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
const readNotes = (index: VaultIndex): Promise<NoteMeta[]> => index.notes()
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface HomeScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  /** Today's local date, 'AAAA-MM-DD'. */
  today: string
  /** The tasks counted for today; null until the index has them. */
  taskCounts: TaskCounts | null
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
  tasksHref: string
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
}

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
}: HomeScreenProps) {
  const now = useNow()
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
        : taskCounts === null || reviews === null
          ? null
          : greetingFact({ files: files.length, tasks: taskCounts, reviews }, today)

  const [latest, ...earlier] = recent

  return (
    <div className="home">
      <header className="home-greeting" data-tour="home-greeting">
        <h1 ref={headingRef} tabIndex={-1} data-rise="soft">
          {salutation(now)}
          {fact === null ? null : <> {fact}</>}
        </h1>
        <p className="home-date" data-rise="" style={{ '--i': 3 } as CSSProperties}>
          {capitalize(fullDate.format(now))}
        </p>
        <BackupReminder now={now} />
        <FolderCopyNotice />
        {studyHref === undefined ? null : (
          <p className="home-study-now" data-rise="" style={{ '--i': 4 } as CSSProperties}>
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
        )}
      </header>

      {start}

      {activity.status === 'ready' ? (
        <div
          className="home-study"
          data-tour="home-study"
          data-rise=""
          style={{ '--i': 6 } as CSSProperties}
        >
          <RetentionLine activity={activity.value} />
        </div>
      ) : null}

      <div
        className="home-grid"
        data-stagger=""
        style={{ '--stagger-from': '200ms' } as CSSProperties}
      >
        <Panel
          title={text.todayTitle}
          className="home-today"
          data-tour="home-today"
          actions={
            <a className="home-link" href={tasksHref}>
              {text.allTasks}
            </a>
          }
        >
          {capture}
          <div className="home-today-list">{todayTasks}</div>
        </Panel>

        <Panel title={text.continueTitle} className="home-continue">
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
                    <span className="home-recent-title">{note.title}</span>
                    <span className="home-recent-meta">
                      <span className="home-recent-folder">{place}</span>
                      <span className="ui-num">{modifiedLabel(note.mtime, now)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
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
