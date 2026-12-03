import { useEffect, useId, useRef, useState } from 'react'
import type { LocalStore } from '@/platform/types'
import { Button } from '@/ui'
import { runCommand } from '@/app/commands/registry'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import './first-steps.css'

/**
 * Set on this device when a vault is created here; Início shows the first steps while it says
 * 'pending', and never again once they are dismissed.
 */
export const FIRST_STEPS_KEY = 'first-steps'

type Step = keyof typeof strings.firstSteps.items

/** Each area in a sentence, with its first action: a palette command, or a screen to open. */
const STEPS: readonly { step: Step; run: () => void }[] = [
  { step: 'notes', run: () => runCommand('notes.new') },
  { step: 'tasks', run: () => runCommand('tasks.capture') },
  {
    step: 'review',
    run: () => {
      navigate({ name: 'review', start: false })
    },
  },
  { step: 'courses', run: () => runCommand('courses.import') },
  { step: 'tracks', run: () => runCommand('tracks.new') },
  { step: 'problems', run: () => runCommand('problems.new') },
]

/**
 * The first steps after a vault is created: what each area is, in a sentence, and the first thing
 * to do there. A panel on Início, never over the work; "Dispensar" remembers it on the device.
 */
export function FirstSteps({ local }: { local: LocalStore }) {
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
    <section className="first-steps" aria-labelledby={titleId}>
      <header className="first-steps-head">
        <div>
          <h2 id={titleId} className="first-steps-title">
            {text.title}
          </h2>
          <p className="first-steps-lead">{text.lead}</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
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
      </header>
      <ul className="first-steps-list">
        {STEPS.map(({ step, run }) => {
          const item = text.items[step]
          return (
            <li key={step} className="first-steps-item">
              <h3 className="first-steps-name">{item.name}</h3>
              <p className="first-steps-text">{item.text}</p>
              <Button size="sm" onClick={run}>
                {item.action}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
