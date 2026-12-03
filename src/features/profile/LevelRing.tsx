import type { CSSProperties, ReactNode } from 'react'
import type { Level } from '@/vault'
import { pointsToNext } from './model'
import { profileStrings as text } from './strings'

const SIZE = 116
const STROKE = 5
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * The avatar inside a ring that fills on the way to the next level, with the level on a pill at
 * its foot. The ring is the level's meter; the fill runs once when the profile opens (on
 * `stroke-dashoffset`, the one property besides transform and opacity that rings may animate).
 */
export function LevelRing({ level, children }: { level: Level | null; children: ReactNode }) {
  const progress = level === null ? 0 : Math.min(Math.max(level.progress, 0), 1)
  const offset = CIRCUMFERENCE * (1 - progress)
  const missing = level === null ? 0 : pointsToNext(level)
  return (
    <div
      className="pf-ring"
      {...(level === null
        ? {}
        : {
            role: 'meter',
            'aria-label': text.levelMeter,
            'aria-valuemin': 0,
            'aria-valuemax': level.span,
            'aria-valuenow': level.into,
            'aria-valuetext': text.levelRing(level.level, missing, level.level + 1),
          })}
      style={
        {
          '--pf-ring-c': CIRCUMFERENCE.toFixed(2),
        } as CSSProperties
      }
    >
      <svg
        className="pf-ring-svg"
        viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`}
        aria-hidden="true"
      >
        <circle
          className="pf-ring-track"
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          strokeWidth={STROKE}
        />
        {level === null ? null : (
          <circle
            className="pf-ring-fill"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            strokeWidth={STROKE}
            strokeDasharray={CIRCUMFERENCE.toFixed(2)}
            strokeDashoffset={offset.toFixed(2)}
          />
        )}
      </svg>
      <div className="pf-ring-avatar">{children}</div>
      {level === null ? null : (
        <span className="pf-level-badge" aria-hidden="true">
          {text.level(level.level)}
        </span>
      )}
    </div>
  )
}
