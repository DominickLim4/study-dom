import { CircleAlert, CircleCheck } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

export type AnnouncementTone = 'positive' | 'negative'

interface Announcement {
  id: number
  message: string
  tone: AnnouncementTone
}

type Announce = (message: string, tone: AnnouncementTone) => void

const AnnouncerContext = createContext<{ current: Announcement | null; announce: Announce } | null>(
  null,
)

const VISIBLE_MS = 8000

/** Results of actions that run outside a screen (from the palette): a quiet line in the top bar. */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Announcement | null>(null)
  const announce = useCallback<Announce>((message, tone) => {
    setCurrent((previous) => ({ id: (previous?.id ?? 0) + 1, message, tone }))
  }, [])

  useEffect(() => {
    if (current === null) return
    const timer = setTimeout(() => {
      setCurrent(null)
    }, VISIBLE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [current])

  return <AnnouncerContext value={{ current, announce }}>{children}</AnnouncerContext>
}

function useAnnouncerContext() {
  const value = useContext(AnnouncerContext)
  if (value === null) throw new Error('the announcer needs an AnnouncerProvider above it')
  return value
}

export function useAnnounce(): Announce {
  return useAnnouncerContext().announce
}

export function AnnouncementLine() {
  const { current } = useAnnouncerContext()
  return (
    <p className="app-announcement" role="status">
      {current === null ? null : (
        <span key={current.id} className="app-announcement-text" data-tone={current.tone}>
          {current.tone === 'positive' ? (
            <CircleCheck aria-hidden="true" />
          ) : (
            <CircleAlert aria-hidden="true" />
          )}
          {current.message}
        </span>
      )}
    </p>
  )
}
