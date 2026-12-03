import type { CSSProperties } from 'react'
import type { BadgeState } from '@/vault'
import { Meter } from '@/ui'
import { Medal } from './Badges'
import { nextGoals } from './model'
import { profileStrings as text } from './strings'

/**
 * The badge tiers closest to being reached, each with what to do in everyday words and how far
 * along it is: the profile's suggestion of what to study next.
 */
export function Goals({ badges }: { badges: readonly BadgeState[] }) {
  const goals = nextGoals(badges, 3)
  if (goals.length === 0) return <p className="pf-quiet">{text.goals.allDone}</p>
  return (
    <ol className="pf-goals">
      {goals.map((goal, index) => {
        const name = text.goals.tierName(goal.badge.name, goal.tier)
        return (
          <li
            key={goal.badge.id}
            className="pf-goal"
            style={{ '--pf-order': index } as CSSProperties}
          >
            <Medal badge={goal.badge} next={goal.tier} size={44} />
            <div className="pf-goal-body">
              <p className="pf-goal-name">{name}</p>
              <p className="pf-goal-sentence">{goal.sentence}</p>
              <div className="pf-goal-way">
                <Meter
                  label={name}
                  value={goal.value}
                  max={goal.target}
                  valueText={text.goals.label(name, goal.value, goal.target)}
                />
                <span className="pf-goal-count">
                  {text.goals.progress(goal.value, goal.target)}
                  <span className="pf-quiet"> · {text.goals.missing(goal.missing)}</span>
                </span>
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
