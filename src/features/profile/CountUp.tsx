import { useEffect, useRef, useState } from 'react'
import { decorativeMotion } from '@/ui/motion'

/** How long a number takes to count up to its value. */
const COUNT_MS = 900

/**
 * The number on its way to `target`: counts up from zero when it first shows, and from the old
 * value when it changes. Decorative, so under reduced motion or with celebrations off it is the
 * target at once.
 */
export function useCountUp(target: number, duration = COUNT_MS): number {
  const animate = decorativeMotion()
  const [shown, setShown] = useState(animate ? 0 : target)
  const from = useRef(animate ? 0 : target)
  useEffect(() => {
    if (!animate) {
      from.current = target
      return
    }
    const begin = from.current
    if (begin === target) return
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - t) ** 3
      const value = Math.round(begin + (target - begin) * eased)
      from.current = value
      setShown(value)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [animate, target, duration])
  return animate ? shown : target
}

/**
 * A number that counts up on screen; assistive technology reads only the final value, never the
 * numbers on the way.
 */
export function CountUp({
  value,
  format = (v) => v.toLocaleString('pt-BR'),
}: {
  value: number
  format?: (value: number) => string
}) {
  const shown = useCountUp(value)
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="ui-visually-hidden">{format(value)}</span>
    </>
  )
}
