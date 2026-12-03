import { CircleAlert, CircleCheck } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Button, Dialog, DialogContent } from '@/ui'
import { strings } from '@/app/strings'
import {
  EMPTY_LINE,
  announceTo,
  dismissFrom,
  setHolding,
  type Announcement,
  type AnnouncementExtras,
  type AnnouncementTone,
  type HeldSummary,
  type LineState,
} from './announcement-queue'

export type { AnnouncementExtras, AnnouncementTone }

export type Announce = (
  message: string,
  tone: AnnouncementTone,
  extras?: AnnouncementExtras,
) => void

interface AnnouncerValue {
  current: Announcement | null
  announce: Announce
  dismiss: (id: number) => void
  holding: boolean
  /** Holds non-error news until the next break (see announcement-queue). */
  setHolding: (holding: boolean) => void
  /** Changes at each break: what else was kept back may show then. */
  breaks: number
}

const AnnouncerContext = createContext<AnnouncerValue | null>(null)

const VISIBLE_MS = 8000
/** Long enough to read the message and reach the action with the keyboard. */
const ACTION_VISIBLE_MS = 15_000

const summary: HeldSummary = (held) =>
  held.length === 1
    ? { message: strings.status.heldOne(held[0] ?? '') }
    : {
        message: strings.status.heldMany(held.length),
        details: { title: strings.status.heldTitle, items: [...held] },
      }

/** Results of actions that run outside a screen (from the palette, the file tree): a quiet line. */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [line, setLine] = useState<LineState>(EMPTY_LINE)
  const announce = useCallback<Announce>((message, tone, extras = {}) => {
    setLine((before) => announceTo(before, message, tone, extras, summary))
  }, [])
  const dismiss = useCallback((id: number) => {
    setLine((before) => dismissFrom(before, id))
  }, [])
  const hold = useCallback((holding: boolean) => {
    setLine((before) => setHolding(before, holding, summary))
  }, [])
  const { current, holding, breaks } = line
  const value = useMemo(
    () => ({
      current,
      announce,
      dismiss,
      holding,
      setHolding: hold,
      breaks,
    }),
    [announce, breaks, current, dismiss, hold, holding],
  )

  return <AnnouncerContext value={value}>{children}</AnnouncerContext>
}

function useAnnouncerContext() {
  const value = useContext(AnnouncerContext)
  if (value === null) throw new Error('the announcer needs an AnnouncerProvider above it')
  return value
}

/** Whether news is held now, the way to hold it, and the count of breaks so far. */
export function useAnnouncementHold(): Pick<AnnouncerValue, 'holding' | 'setHolding' | 'breaks'> {
  const { holding, setHolding: hold, breaks } = useAnnouncerContext()
  return useMemo(() => ({ holding, setHolding: hold, breaks }), [breaks, hold, holding])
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
