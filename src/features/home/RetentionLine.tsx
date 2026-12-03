import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { StudyActivity } from '@/vault'
import { retentionFacts, retentionLayout, type RetentionDay } from './retention'
import { homeStrings as text } from './strings'

const dayLabel = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

/** A local 'AAAA-MM-DD' as a date at noon. */
function dateOf(value: string): Date {
  const [year = 1970, month = 1, day = 1] = value.split('-').map(Number)
  const date = new Date(2000, month - 1, day, 12)
  date.setFullYear(year)
  return date
}

function describeDay(day: RetentionDay): string {
  const label = dayLabel.format(dateOf(day.date))
  if (day.side === 'future') return text.retention.futureDay(label, day.due)
  return text.retention.pastDay(
    day.side === 'today' ? text.retention.today : label,
    day.studied,
    day.focusMinutes,
    day.side === 'today' ? day.due : null,
  )
}

/** The width the line has, followed as the pane changes size. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (element === null) return
    setWidth(element.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])
  return [ref, width]
}

/**
 * The retention line: one strip of days with today as the hinge. To the left, the days studied
 * (taller for more focused minutes); to the right, the reviews forecast to fall due, drawn as a
 * forecast. The only accent of the Home. Its facts are also one sentence, and the day under the
 * pointer or the keyboard is described in words below it.
 */
export function RetentionLine({ activity }: { activity: StudyActivity }) {
  const id = useId()
  const [ref, width] = useWidth()
  const layout = retentionLayout(activity, width === 0 ? 720 : width)
  const facts = retentionFacts(layout)
  const hinge = layout.days.findIndex((day) => day.side === 'today')
  const [selected, setSelected] = useState<number | null>(null)
  const shown = selected === null ? null : (layout.days[selected] ?? null)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = layout.days.length - 1
    const from = selected ?? hinge
    let next: number | null = null
    if (event.key === 'ArrowLeft') next = Math.max(0, from - 1)
    else if (event.key === 'ArrowRight') next = Math.min(last, from + 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === null) return
    event.preventDefault()
    setSelected(next)
  }

  const sentence = layout.empty ? text.retention.empty : text.retention.summary(facts)

  return (
    <section className="home-retention" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="ui-visually-hidden">
        {text.retention.title}
      </h2>
      <div
        ref={ref}
        className="retention"
        data-empty={layout.empty || undefined}
        role="group"
        tabIndex={0}
        aria-label={text.retention.title}
        aria-describedby={`${id}-facts`}
        onKeyDown={onKeyDown}
        onFocus={() => {
          setSelected((current) => current ?? hinge)
        }}
        onBlur={() => {
          setSelected(null)
        }}
        onMouseLeave={() => {
          setSelected(null)
        }}
      >
        {layout.days.map((day, index) => (
          <span
            key={day.date}
            className="retention-day"
            data-side={day.side}
            data-studied={day.studied || undefined}
            data-selected={index === selected || undefined}
            title={describeDay(day)}
            // Movement, not entry: Firefox sends mouseenter when a day renders or grows in under a
            // resting pointer, which would swap the summary for a day nobody pointed at. A tap still
            // sends its compatibility mousemove, so touch keeps picking a day.
            onMouseMove={() => {
              setSelected(index)
            }}
          >
            <span
              className="retention-mark"
              data-zero={day.weight === 0 || undefined}
              data-grow="y"
              style={{
                transform: `scaleY(${String(day.weight === 0 ? 1 : day.weight)})`,
                // The marks grow in as one sweep from the oldest day to the furthest forecast.
                animationDelay: `${String(200 + Math.round((index / layout.days.length) * 360))}ms`,
              }}
            />
          </span>
        ))}
      </div>
      <div className="retention-axis" aria-hidden="true">
        <span>{text.retention.daysAgo(Math.max(0, facts.pastDays - 1))}</span>
        <span
          className="retention-axis-today"
          style={{ left: `${String(((hinge + 1) / Math.max(1, layout.days.length)) * 100)}%` }}
        >
          {text.retention.today}
        </span>
        <span>{text.retention.daysAhead(facts.futureDays)}</span>
      </div>
      <p id={`${id}-facts`} className="retention-caption" aria-live="polite">
        {shown === null ? sentence : describeDay(shown)}
      </p>
    </section>
  )
}
