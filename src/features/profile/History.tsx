import {
  BookOpenCheck,
  Braces,
  CircleCheck,
  GalleryVerticalEnd,
  GraduationCap,
  Newspaper,
  Repeat,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import type { HistoryEntry, HistoryItem, ItemKind } from '@/vault'
import type { ProfileHistory } from '@/session/profile'
import { Button, Spinner } from '@/ui'
import { historyDay } from './model'
import { profileStrings as text } from './strings'

const ICONS: Readonly<Record<ItemKind, LucideIcon>> = {
  focus: Timer,
  review: Repeat,
  attempt: Braces,
  activity: CircleCheck,
  'lesson-done': GraduationCap,
  studied: BookOpenCheck,
  post: Newspaper,
  deck: GalleryVerticalEnd,
}

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

/** A short fact beside the label: the minutes of a session, the cases of an attempt. */
function detailOf(entry: HistoryEntry): string | null {
  const detail = entry.detail
  if (detail.kind === 'focus') return text.history.focusMinutes(detail.minutes)
  if (detail.kind === 'attempt') return text.history.attempt(detail.passed, detail.total)
  return null
}

export interface HistoryProps {
  history: ProfileHistory
  today: string
  itemHref: (item: HistoryItem) => string | null
  openItem: (item: HistoryItem, beside: boolean) => void
}

function ItemLink({
  item,
  itemHref,
  openItem,
}: {
  item: HistoryItem
  itemHref: HistoryProps['itemHref']
  openItem: HistoryProps['openItem']
}) {
  const href = item.title === undefined ? null : itemHref(item)
  if (item.title === undefined) {
    return <span className="pf-quiet">{text.history.missing}</span>
  }
  if (href === null) return <span>{item.title}</span>
  return (
    <a
      href={href}
      className="pf-link"
      onClick={(event) => {
        if (event.button !== 0 || event.altKey || event.shiftKey) return
        event.preventDefault()
        openItem(item, event.metaKey || event.ctrlKey)
      }}
    >
      {item.title}
    </a>
  )
}

/** The timeline: days newest first ("Hoje", "Ontem", then dates), each entry with what it earned. */
export function History({ history, today, itemHref, openItem }: HistoryProps) {
  if (history.status === 'loading') {
    return (
      <p className="pf-quiet pf-state" role="status">
        <Spinner size={14} label={null} />
        {text.loading}
      </p>
    )
  }
  if (history.status === 'error') {
    return (
      <p className="pf-error" role="alert">
        {text.history.loadFailed}
      </p>
    )
  }
  if (history.days.length === 0) return <p className="pf-quiet">{text.history.empty}</p>
  const shown = history.days.reduce((sum, day) => sum + day.entries.length, 0)
  return (
    <div className="pf-history">
      {history.days.map((day) => (
        <section key={day.date} className="pf-history-day" aria-label={historyDay(day.date, today)}>
          <h3 className="pf-history-date">{historyDay(day.date, today)}</h3>
          <ol className="pf-history-list">
            {day.entries.map((entry) => {
              const Icon = ICONS[entry.kind]
              const detail = detailOf(entry)
              return (
                <li key={entry.id} className="pf-history-entry" data-kind={entry.kind}>
                  <span className="pf-history-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="pf-history-text">
                    <span className="pf-history-label">
                      {entry.label}
                      {detail === null ? null : <span className="pf-quiet"> · {detail}</span>}
                    </span>
                    {entry.item === null ? null : (
                      <span className="pf-history-item">
                        <ItemLink item={entry.item} itemHref={itemHref} openItem={openItem} />
                      </span>
                    )}
                  </span>
                  <span className="pf-history-meta">
                    <span className="pf-history-points" data-zero={entry.points === 0 || undefined}>
                      {entry.points === 0
                        ? text.history.noPoints
                        : text.history.points(entry.points)}
                    </span>
                    <time className="pf-quiet" dateTime={entry.at}>
                      {time.format(new Date(entry.at))}
                    </time>
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      ))}
      <div className="pf-history-foot">
        <span className="pf-quiet">{text.history.count(shown, history.total)}</span>
        {history.more ? (
          <Button size="sm" busy={history.loadingMore} onClick={history.loadMore}>
            {text.history.loadMore}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
