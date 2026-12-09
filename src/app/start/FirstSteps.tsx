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
import { useNavLayout } from '@/app/shell/nav-layout'
import { firstStepsShown, visibleSteps, type FirstStepsDone } from './first-steps-model'
import './first-steps.css'

/** After the greeting, the date and the backup line (HomeScreen's entrance), before the retention line. */
const RISE = { '--i': 5 } as CSSProperties

/**
 * Set on this device when a vault is created here; Início shows the first steps while it says
 * 'pending', and never again once they are dismissed.
 */
export const FIRST_STEPS_KEY = 'first-steps'

type Step = keyof typeof strings.firstSteps.items
type Done = FirstStepsDone

/** Each step's one action. */
const ACTIONS: Record<Step, () => void> = {
  note: () => {
    runCommand('notes.new')
  },
  deck: () => {
    runCommand('decks.new')
  },
  review: () => {
    navigate({ name: 'review', start: false })
  },
}

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface FirstStepsProps {
  local: LocalStore
  /** Whether a note is one the person wrote (not a lesson, a statement or a track). */
  isMine: (path: VaultPath) => boolean
}

/**
 * The first steps after a vault is created: a short checklist under the greeting, each step
 * ticked once it has happened, never over the work. "Dispensar" remembers it on the device, and
 * so does the last step happening: once all three are done, they go for good.
 */
export function FirstSteps({ local, isMine }: FirstStepsProps) {
  const text = strings.firstSteps
  const [stored, setStored] = useState<unknown>(undefined)
  const titleId = useId()
  const mounted = useRef(true)
  const done = useStepsDone(isMine, stored === 'pending')
  // A step of an area hidden from the navigation is left out; the others do not wait for it.
  const { hidden } = useNavLayout()
  const steps = visibleSteps(hidden)
  const shown = firstStepsShown(stored, done, hidden)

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
        if (alive) setStored(value)
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [local])

  // Every step happened: remembered on the device, so they do not come back. (Every area hidden
  // is not that: shown again, they come back.)
  const finished = stored === 'pending' && done !== null && steps.length > 0 && !shown
  useEffect(() => {
    if (finished) void local.set(FIRST_STEPS_KEY, 'done').catch(() => undefined)
  }, [finished, local])

  if (!shown) return null
  return (
    <section className="first-steps" aria-labelledby={titleId} data-rise="" style={RISE}>
      <h2 id={titleId} className="first-steps-title">
        {text.title}
      </h2>
      <Steps steps={steps} done={done} />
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
              if (mounted.current) setStored('dismissed')
            })
        }}
      >
        {text.dismiss}
      </Button>
    </section>
  )
}

/** What the index already knows of each step; null until it has answered (or while not shown). */
function useStepsDone(isMine: (path: VaultPath) => boolean, wanted: boolean): Done | null {
  // Read again whenever the app wrote to the log: a review is only in the log.
  const logVersion = useLogVersion()
  const read = useMemo(
    () =>
      async (index: VaultIndex): Promise<Done | null> => {
        if (!wanted) return null
        const now = new Date().toISOString()
        const [notes, decks, activity] = await Promise.all([
          index.noteList(),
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
    [isMine, logVersion, wanted],
  )
  const progress = useIndexData(read)
  return progress.status === 'ready' ? progress.value : null
}

/** The steps; none is ticked until the index has answered. */
function Steps({ steps, done }: { steps: readonly Step[]; done: Done | null }) {
  const text = strings.firstSteps

  return (
    <ol className="first-steps-list">
      {steps.map((step) => {
        const run = ACTIONS[step]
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
