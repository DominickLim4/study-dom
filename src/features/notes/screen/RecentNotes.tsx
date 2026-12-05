import { CalendarDays, FilePlus2, FileText } from 'lucide-react'
import { useCallback, useId, useState, type ReactNode, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useVaultIndex } from '@/session'
import { Button, EmptyState, MenuItem, MoreMenu, Notice } from '@/ui'
import type { IndexStatus, NoteMeta, VaultIndex } from '@/vault'
import { notesStrings } from '@/features/notes/strings'

const text = notesStrings.recent
const LIMIT = 12

const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
const fullDate = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** "agora", "há 5 minutos", "ontem", "há 3 dias"; a date past a month. */
export function changedWhen(mtime: number, now: number): string {
  const seconds = Math.round((mtime - now) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return relative.format(0, 'second')
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (abs < 30 * 86_400) return relative.format(Math.round(seconds / 86_400), 'day')
  return `em ${fullDate.format(mtime)}`
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

interface Listing {
  status: IndexStatus
  notes: NoteMeta[]
}

export interface RecentNotesProps {
  headingRef: Ref<HTMLHeadingElement>
  noteHref: (path: VaultPath) => string
  creating: boolean
  onCreate: () => void
  onDaily: () => void
}

/** The notes area with no note open: the notes changed last, and the way to start a new one. */
export function RecentNotes({
  headingRef,
  noteHref,
  creating,
  onCreate,
  onDaily,
}: RecentNotesProps) {
  const read = useCallback(async (index: VaultIndex): Promise<Listing> => {
    const [status, notes] = await Promise.all([index.status(), index.notes()])
    return { status, notes }
  }, [])
  const listing = useIndexData(read)
  const index = useVaultIndex()
  const [rebuilding, setRebuilding] = useState(false)
  const howtoId = useId()
  const howto = (
    <section className="notes-howto" aria-labelledby={howtoId}>
      <h2 id={howtoId}>{text.howto.title}</h2>
      <dl>
        {text.howto.items.map((item) => (
          <div key={item.key}>
            <dt>
              <kbd>{item.key}</kbd>
            </dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
  // The clock for "há 5 minutos", read once per visit to the list.
  const [now] = useState(() => Date.now())

  let content: ReactNode
  const failed =
    listing.status === 'error' ||
    (listing.status === 'ready' &&
      listing.value.status.phase === 'error' &&
      listing.value.notes.length === 0)
  if (failed) {
    content = (
      <>
        <Notice
          tone="negative"
          action={
            <Button
              size="sm"
              busy={rebuilding}
              disabled={index === null}
              onClick={() => {
                if (index === null) return
                setRebuilding(true)
                index
                  .rebuild()
                  .catch(() => undefined)
                  .finally(() => {
                    setRebuilding(false)
                  })
              }}
            >
              {text.rebuild}
            </Button>
          }
        >
          {text.failed}
        </Notice>
        {howto}
      </>
    )
  } else if (
    listing.status === 'loading' ||
    (listing.value.status.phase !== 'ready' && listing.value.notes.length === 0)
  ) {
    const status = listing.status === 'ready' ? listing.value.status : null
    content = (
      <div className="notes-recent-loading" aria-busy="true">
        <p className="notes-recent-progress" role="status">
          {text.indexing(status?.indexed ?? 0, status?.total ?? 0)}
        </p>
        <ul className="notes-recent-list" aria-hidden="true">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="notes-recent-row notes-recent-placeholder">
              <span />
              <span />
            </li>
          ))}
        </ul>
      </div>
    )
  } else if (listing.value.notes.length === 0) {
    content = (
      <>
        <EmptyState data-tour="notes-list">{text.empty}</EmptyState>
        {howto}
      </>
    )
  } else {
    const notes = [...listing.value.notes].sort((a, b) => b.mtime - a.mtime).slice(0, LIMIT)
    content = (
      <ul className="notes-recent-list" data-tour="notes-list">
        {notes.map((note) => {
          const folder = folderOf(note.path)
          return (
            <li key={note.path}>
              <a className="notes-recent-row" href={noteHref(note.path)}>
                <FileText className="notes-recent-icon" aria-hidden="true" />
                <span className="notes-recent-name">
                  <span className="notes-recent-title">{note.title}</span>
                  <span className="notes-recent-folder">{folder === '' ? text.root : folder}</span>
                </span>
                <span className="notes-recent-when">
                  {text.changed(changedWhen(note.mtime, now))}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    )
  }

  const total = listing.status === 'ready' ? listing.value.notes.length : null

  return (
    <section className="notes-recent">
      <header className="notes-recent-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            {notesStrings.title}
          </h1>
          <p className="notes-recent-lead">
            {total === null || total === 0
              ? text.lead
              : `${text.count(total)} no vault. ${text.lead}`}
          </p>
        </div>
        <div className="notes-recent-actions">
          <Button
            variant="primary"
            icon={<FilePlus2 aria-hidden="true" />}
            busy={creating}
            data-tour="notes-new"
            onClick={onCreate}
          >
            {notesStrings.newNote}
          </Button>
          <MoreMenu label={text.more} data-tour="notes-more">
            <MenuItem icon={<CalendarDays aria-hidden="true" />} onSelect={onDaily}>
              {notesStrings.dailyNote}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      <h2 className="notes-recent-subtitle">{text.title}</h2>
      {content}
    </section>
  )
}
