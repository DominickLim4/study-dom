import { useEffect, useRef } from 'react'
import { noteReturn, nudgeDue, startPresence, type ReturnKind } from './presence'

// Watches the page for the person stepping away and coming back, and for a long idle stretch. Only
// listens: it never moves the focus and never prevents an event.

export interface PresenceOptions {
  /** Absences of at least this long are told; null: none are. */
  resumeMs: number | null
  /** Idle this long asks the gentle question; null: never. */
  nudgeMs: number | null
  onReturn: (awayMs: number) => void
  onNudge: () => void
  /** The person typed into a field: whatever was offered on return has served its purpose. */
  onTyping: () => void
}

const CHECK_MS = 15_000
const MOVE_EVERY_MS = 1000

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color'].includes(
      target.type,
    )
  }
  return false
}

/** A keydown that writes something, as opposed to moving around or a shortcut. */
function isTyping(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false
  return (
    isEditable(event.target) &&
    (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Enter')
  )
}

export function usePresence(options: PresenceOptions): void {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })
  const active = options.resumeMs !== null || options.nudgeMs !== null

  useEffect(() => {
    if (!active) return
    let presence = startPresence(Date.now())
    let lastMove = 0
    const back = (kind: ReturnKind) => {
      const { resumeMs } = latest.current
      const result = noteReturn(presence, Date.now(), kind, resumeMs ?? Number.POSITIVE_INFINITY)
      presence = result.presence
      if (result.awayMs !== null) latest.current.onReturn(result.awayMs)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') back('visible')
    }
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event)) {
        back('typing')
        latest.current.onTyping()
      } else back('input')
    }
    const onInput = () => {
      back('input')
    }
    const onMove = () => {
      const now = Date.now()
      if (now - lastMove < MOVE_EVERY_MS) return
      lastMove = now
      back('input')
    }
    const check = () => {
      const { nudgeMs } = latest.current
      if (nudgeMs === null) return
      const result = nudgeDue(presence, Date.now(), document.visibilityState === 'visible', nudgeMs)
      presence = result.presence
      if (result.due) latest.current.onNudge()
    }
    const timer = setInterval(check, CHECK_MS)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onInput, true)
    window.addEventListener('wheel', onInput, { capture: true, passive: true })
    window.addEventListener('touchstart', onInput, { capture: true, passive: true })
    window.addEventListener('pointermove', onMove, { capture: true, passive: true })
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onInput, true)
      window.removeEventListener('wheel', onInput, true)
      window.removeEventListener('touchstart', onInput, true)
      window.removeEventListener('pointermove', onMove, true)
    }
  }, [active])
}
