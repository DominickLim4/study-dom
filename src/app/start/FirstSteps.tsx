import { Check } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import type { VaultIndex } from '@/vault'
import { Button } from '@/ui'
import { runCommand } from '@/app/commands/registry'
import { useLogVersion } from '@/app/events-host'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import './first-steps.css'

/** After the greeting, the date and the backup line (HomeScreen's entrance), before the retention line. */
const RISE = { '--i': 5 } as CSSProperties

/**
 * Set on this device when a vault is created here; Início shows the first steps while it says
 * 'pending', and never again once they are dismissed.
 */
export const FIRST_STEPS_KEY = 'first-steps'

type Step = keyof typeof strings.firstSteps.items
type Done = Record<Step, boolean>

/** Three steps in the order a person new to the app takes them, each with its one action. */
const STEPS: readonly { step: Step; run: () => void }[] = [
  { step: 'note', run: () => runCommand('notes.new') },
  { step: 'deck', run: () => runCommand('decks.new') },
  {
    step: 'review',
    run: () => {
      navigate({ name: 'review', start: false })
    },
  },
]

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface FirstStepsProps {
  local: LocalStore
  /** Whether a note is one the person wrote (not a lesson, a statement or a track). */
  isMine: (path: VaultPath) => boolean
}

/**
 * The first steps after a vault is created: a short checklist under the greeting, each step
 * ticked once it has happened, never over the work. "Dispensar" remembers it on the device.
 */
export function FirstSteps({ local, isMine }: FirstStepsProps) {
  const text = strings.firstSteps
  const [shown, setShown] = useState(false)
  const titleId = useId()
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    local.get<unknown>(FIRST_STEPS_KEY).then(
      (value) => {
        if (alive) setShown(value === 'pending')
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [local])

  if (!shown) return null
  return (
    <section className="first-steps" aria-labelledby={titleId} data-rise="" style={RISE}>
      <h2 id={titleId} className="first-steps-title">
        {text.title}
      </h2>
      <Steps isMine={isMine} />
      <Button
        size="sm"
        variant="ghost"
        className="first-steps-dismiss"
        onClick={() => {
          // Saved, then hidden: what the screen shows is what a reload brings back. A failed
          // save still hides it, for this session.
          void local
            .set(FIRST_STEPS_KEY, 'dismissed')
            .catch(() => undefined)
            .then(() => {
              if (mounted.current) setShown(false)
            })
        }}
      >
        {text.dismiss}
      </Button>
    </section>
  )
}

/** The steps, read from what the index already knows; none is ticked until it has answered. */
function Steps({ isMine }: { isMine: (path: VaultPath) => boolean }) {
  const text = strings.firstSteps
  // Read again whenever the app wrote to the log: a review is only in the log.
  const logVersion = useLogVersion()
  const read = useMemo(
    () =>
      async (index: VaultIndex): Promise<Done> => {
        const now = new Date().toISOString()
        const [notes, decks, activity] = await Promise.all([
          index.notes(),
          index.decks(now, TIME_ZONE),
          index.activity(now, TIME_ZONE),
        ])
        return {
          note: notes.some((note) => isMine(note.path)),
          deck: decks.decks.length > 0,
          review: activity.totals.all.reviews > 0,
        }
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isMine, logVersion],
  )
  const progress = useIndexData(read)
  const done: Done | null = progress.status === 'ready' ? progress.value : null

  return (
    <ol className="first-steps-list">
      {STEPS.map(({ step, run }) => {
        const finished = done?.[step] === true
        return (
          <li key={step} className="first-steps-item" data-done={finished ? '' : undefined}>
            <span className="first-steps-mark" aria-hidden="true">
              {/* A step done pops its tick in (motion.css), once, when it shows. */}
              {finished ? <Check data-pop="" /> : null}
            </span>
            {finished ? (
              <span className="first-steps-name">
                {text.items[step]}
                <span className="ui-visually-hidden"> {text.done}</span>
              </span>
            ) : (
              <button type="button" className="first-steps-action" onClick={run}>
                {text.items[step]}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}
