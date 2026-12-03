import { CircleAlert, CircleCheck } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Button, Dialog, DialogContent } from '@/ui'
import { strings } from '@/app/strings'

export type AnnouncementTone = 'positive' | 'negative'

export interface AnnouncementExtras {
  /** One action offered with the message (Desfazer); it ends the announcement. */
  action?: { label: string; run: () => void }
  /** A list behind a "details" button, for results that need more than one line. */
  details?: { title: string; items: string[] }
  /**
   * Waits for the message on the line to end instead of replacing it: for news that is not the
   * result of what the person just did (a level up, a badge), so it never hides that result.
   */
  wait?: boolean
}

interface Announcement extends AnnouncementExtras {
  id: number
  message: string
  tone: AnnouncementTone
}

export type Announce = (
  message: string,
  tone: AnnouncementTone,
  extras?: AnnouncementExtras,
) => void

const AnnouncerContext = createContext<{
  current: Announcement | null
  announce: Announce
  dismiss: (id: number) => void
} | null>(null)

const VISIBLE_MS = 8000
/** Long enough to read the message and reach the action with the keyboard. */
const ACTION_VISIBLE_MS = 15_000

/** Results of actions that run outside a screen (from the palette, the file tree): a quiet line. */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [line, setLine] = useState<{
    current: Announcement | null
    waiting: Announcement[]
    last: number
  }>({ current: null, waiting: [], last: 0 })
  const announce = useCallback<Announce>((message, tone, extras = {}) => {
    setLine((before) => {
      const next = { id: before.last + 1, message, tone, ...extras }
      if (extras.wait === true && before.current !== null) {
        return { ...before, waiting: [...before.waiting, next], last: next.id }
      }
      return { ...before, current: next, last: next.id }
    })
  }, [])
  const dismiss = useCallback((id: number) => {
    setLine((before) => {
      if (before.current?.id !== id) return before
      const [next = null, ...rest] = before.waiting
      return { ...before, current: next, waiting: rest }
    })
  }, [])

  return (
    <AnnouncerContext value={{ current: line.current, announce, dismiss }}>
      {children}
    </AnnouncerContext>
  )
}

function useAnnouncerContext() {
  const value = useContext(AnnouncerContext)
  if (value === null) throw new Error('the announcer needs an AnnouncerProvider above it')
  return value
}

export function useAnnounce(): Announce {
  return useAnnouncerContext().announce
}

/**
 * The status line. It stays while the pointer or the keyboard is on it, so an action such as
 * Desfazer never disappears under the hand reaching for it.
 */
export function AnnouncementLine() {
  const { current, dismiss } = useAnnouncerContext()
  const [held, setHeld] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)

  useEffect(() => {
    if (current === null || held || detailsOpen) return
    const hasMore = current.action !== undefined || current.details !== undefined
    const timer = setTimeout(
      () => {
        dismiss(current.id)
      },
      hasMore ? ACTION_VISIBLE_MS : VISIBLE_MS,
    )
    return () => {
      clearTimeout(timer)
    }
  }, [current, held, detailsOpen, dismiss])

  return (
    <div
      className="app-announcement"
      data-has-action={current?.action !== undefined || current?.details !== undefined || undefined}
      onPointerEnter={() => {
        setHeld(true)
      }}
      onPointerLeave={() => {
        setHeld(false)
      }}
      onFocus={() => {
        setHeld(true)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false)
      }}
    >
      <p className="app-announcement-line" role="status">
        {current === null ? null : (
          <span key={current.id} className="app-announcement-text" data-tone={current.tone}>
            {current.tone === 'positive' ? (
              <CircleCheck aria-hidden="true" />
            ) : (
              <CircleAlert aria-hidden="true" />
            )}
            <span className="app-announcement-message" title={current.message}>
              {current.message}
            </span>
          </span>
        )}
      </p>
      {current?.details === undefined ? null : (
        <Button
          size="sm"
          variant="ghost"
          className="app-announcement-action"
          onClick={() => {
            setDetailsOpen(true)
          }}
        >
          {strings.status.details}
        </Button>
      )}
      {current?.action === undefined ? null : (
        <Button
          size="sm"
          className="app-announcement-action"
          onClick={() => {
            const { action, id } = current
            dismiss(id)
            setHeld(false)
            action?.run()
          }}
        >
          {current.action.label}
        </Button>
      )}
      <Dialog open={detailsOpen && current?.details !== undefined} onOpenChange={setDetailsOpen}>
        {current?.details === undefined ? null : (
          <DialogContent title={current.details.title} description={current.message}>
            <ul className="app-announcement-details">
              {current.details.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
