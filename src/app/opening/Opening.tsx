import { Dialog as RadixDialog } from 'radix-ui'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import type { LocalStore } from '@/platform/types'
import { Button } from '@/ui'
import { decorativeMotion } from '@/ui/motion'
import { setOpeningShown } from '@/app/guides/guides'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import { navIcons } from '@/app/shell/NavList'
import { destinationLabel, destinationRoute, type Destination } from '@/app/shell/nav-model'
import { finishOpening, loadOpening } from './opening-state'
import './opening.css'

// The opening, once, after a vault is created on this device: a safe drawn in a few fine lines
// in the middle of the screen, a key glides in and turns, the door swings open, the safe eases
// up, and the areas of the app appear as thought balloons whose trails lead back to it, under
// "Por onde quer começar?". Choosing a balloon goes to that area (whose own guide then starts);
// "Explorar sozinho", "Pular" and Esc stay on Início. Início is already there behind it. The
// timings live in opening.css; SEQUENCE_MS is when the last balloon has arrived.

const text = strings.opening

/** The areas, in the order the balloons appear. */
export const OPENING_AREAS = [
  'notes',
  'courses',
  'tracks',
  'decks',
  'problems',
  'tasks',
  'blog',
] as const satisfies readonly Destination[]

export type OpeningArea = (typeof OPENING_AREAS)[number]

/** When the last balloon is in place, in full motion and in the still version. */
const SEQUENCE_MS = 4400
const STILL_SEQUENCE_MS = 800

const PHONE = '(max-width: 640px)'

/** A balloon's trail, from the balloon toward the safe: distance from its edge and size, in px. */
const TRAIL = [
  { at: 40, size: 6 },
  { at: 25, size: 9.5 },
  { at: 8, size: 14 },
] as const

type Phase = 'waiting' | 'open' | 'closed'

/** Plays the opening when this device asked for it; renders nothing otherwise. */
export function Opening({ local }: { local: LocalStore }) {
  const [phase, setPhase] = useState<Phase>('waiting')
  const ending = useRef<OpeningArea | 'explore' | null>(null)

  useEffect(() => {
    let alive = true
    void loadOpening(local).then((show) => {
      if (!alive) return
      if (show) {
        setOpeningShown(true)
        setPhase('open')
      } else {
        // Creating the vault said it was coming; it is not.
        setOpeningShown(false)
        setPhase('closed')
      }
    })
    return () => {
      alive = false
    }
  }, [local])

  function end(choice: OpeningArea | 'explore') {
    if (ending.current !== null) return
    ending.current = choice
    void finishOpening(local)
    // The area loads behind the layer while it fades away.
    if (choice !== 'explore') navigate(destinationRoute(choice))
    setPhase('closed')
  }

  if (phase === 'waiting') return null
  return (
    <RadixDialog.Root
      open={phase === 'open'}
      onOpenChange={(open) => {
        if (!open) end('explore')
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Content
          className="opening"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusScreen()
          }}
        >
          <OpeningScene onEnd={end} />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

/**
 * After the layer is gone the keyboard goes to the screen's title: Início's, or the chosen
 * area's once it has loaded (a lazy screen may take a few frames).
 */
function focusScreen(): void {
  let tries = 0
  const attempt = () => {
    const title = document.querySelector<HTMLElement>('.app-sheet [data-pane-id] h1[tabindex]')
    if (title !== null) {
      if (!title.contains(document.activeElement)) title.focus({ preventScroll: true })
      return
    }
    tries += 1
    if (tries < 60) requestAnimationFrame(attempt)
    else document.querySelector<HTMLElement>('.app-sheet [data-pane-id]')?.focus()
  }
  requestAnimationFrame(attempt)
}

/**
 * Points each balloon's trail at the safe: the trail leaves the balloon on the line between their
 * centres, and the balloon grows from that point. Measured on the resting layout (and again
 * when the window changes size).
 */
function placeTrails(safe: HTMLElement, list: HTMLElement): void {
  const box = safe.getBoundingClientRect()
  const safeX = box.left + box.width / 2
  const safeY = box.top + box.height / 2
  const k = matchMedia(PHONE).matches ? 0.75 : 1
  for (const balloon of list.querySelectorAll<HTMLElement>('.opening-balloon')) {
    const rect = balloon.getBoundingClientRect()
    const halfW = rect.width / 2
    const halfH = rect.height / 2
    const dx = safeX - (rect.left + halfW)
    const dy = safeY - (rect.top + halfH)
    const length = Math.hypot(dx, dy) || 1
    const ux = dx / length
    const uy = dy / length
    // Where the line leaves the balloon, on the ellipse that fits inside its pill.
    const reach = 1 / Math.hypot(ux / halfW, uy / halfH)
    const ax = halfW + ux * reach
    const ay = halfH + uy * reach
    balloon.style.setProperty('--ox', `${ax.toFixed(1)}px`)
    balloon.style.setProperty('--oy', `${ay.toFixed(1)}px`)
    balloon.querySelectorAll<HTMLElement>('.opening-dot').forEach((dot, index) => {
      const step = TRAIL[index]
      if (step === undefined) return
      const size = step.size * k
      const at = step.at * k
      dot.style.setProperty('--size', `${size.toFixed(1)}px`)
      dot.style.setProperty('--x', `${(ax + ux * at).toFixed(1)}px`)
      dot.style.setProperty('--y', `${(ay + uy * at).toFixed(1)}px`)
    })
  }
}

function OpeningScene({ onEnd }: { onEnd: (choice: OpeningArea | 'explore') => void }) {
  const root = useRef<HTMLDivElement>(null)
  const safe = useRef<HTMLDivElement>(null)
  const skip = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const touched = useRef(false)
  const frame = useRef(0)
  const [still] = useState(() => !decorativeMotion())

  // Gone (after its fade): guides may start now.
  useEffect(
    () => () => {
      setOpeningShown(false)
    },
    [],
  )

  // Before the first paint: the trails, where the safe starts (the middle of the screen), then the
  // sequence plays.
  useLayoutEffect(() => {
    const scene = root.current
    const box = safe.current
    const balloons = list.current
    if (scene === null || box === null || balloons === null) return
    placeTrails(box, balloons)
    if (!still) {
      const area = scene.getBoundingClientRect()
      const rect = box.getBoundingClientRect()
      const middle = area.top + Math.min(area.height, window.innerHeight) / 2
      const shift = Math.max(0, middle - (rect.top + rect.height / 2))
      scene.style.setProperty('--opening-shift', `${shift.toFixed(1)}px`)
    }
    scene.dataset['play'] = still ? 'still' : 'full'
    const onResize = () => {
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        placeTrails(box, balloons)
      })
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      cancelAnimationFrame(frame.current)
    }
  }, [still])

  // Once the balloons are in, the keyboard goes to the first one, unless the person already moved.
  useEffect(() => {
    const timer = setTimeout(
      () => {
        if (touched.current || document.activeElement !== skip.current) return
        list.current?.querySelector<HTMLButtonElement>('.opening-balloon')?.focus()
      },
      still ? STILL_SEQUENCE_MS : SEQUENCE_MS,
    )
    return () => {
      clearTimeout(timer)
    }
  }, [still])

  // A hint of depth: the safe and the balloons lean a few px away from the pointer.
  function onPointerMove(event: MouseEvent<HTMLDivElement>) {
    const scene = root.current
    if (still || scene === null) return
    const x = event.clientX / window.innerWidth - 0.5
    const y = event.clientY / window.innerHeight - 0.5
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      scene.style.setProperty('--px', x.toFixed(3))
      scene.style.setProperty('--py', y.toFixed(3))
    })
  }

  function onArrows(event: KeyboardEvent<HTMLUListElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.opening-balloon')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    const last = buttons.length - 1
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? at === last
          ? 0
          : at + 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? at === 0
            ? last
            : at - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  const words = text.question.split(' ')

  return (
    <div
      ref={root}
      className="opening-scene"
      onKeyDown={() => {
        touched.current = true
      }}
      onPointerDown={() => {
        touched.current = true
      }}
      onMouseMove={onPointerMove}
    >
      <div className="opening-wash" aria-hidden="true" />
      <div className="opening-bar">
        <span className="opening-brand" aria-hidden="true">
          {strings.appName}
        </span>
        <Button
          ref={skip}
          variant="ghost"
          size="sm"
          className="opening-skip"
          onClick={() => {
            onEnd('explore')
          }}
        >
          {text.skip}
        </Button>
      </div>

      <div className="opening-stage">
        <div ref={safe} className="opening-safe" aria-hidden="true">
          <SafeArt />
        </div>

        <div className="opening-heading">
          <RadixDialog.Title className="opening-question">
            {words.map((word, index) => (
              <span key={word}>
                <span className="opening-word">
                  <span className="opening-word-in" style={{ '--w': index } as CSSProperties}>
                    {word}
                  </span>
                </span>
                {index < words.length - 1 ? ' ' : null}
              </span>
            ))}
          </RadixDialog.Title>
          <p className="opening-hint">{text.hint}</p>
        </div>

        <ul ref={list} className="opening-balloons" aria-label={text.question} onKeyDown={onArrows}>
          {OPENING_AREAS.map((area, index) => {
            const Icon = navIcons[area]
            return (
              <li key={area} className="opening-slot">
                <button
                  type="button"
                  className="opening-balloon"
                  style={{ '--n': index } as CSSProperties}
                  // Hover follows the pointer moving, not entering: Firefox sends mouseenter
                  // when a balloon appears under a still pointer.
                  onMouseMove={(event) => {
                    event.currentTarget.dataset['hover'] = ''
                  }}
                  onMouseLeave={(event) => {
                    delete event.currentTarget.dataset['hover']
                  }}
                  onClick={() => {
                    onEnd(area)
                  }}
                >
                  <span className="opening-drift">
                    <span className="opening-lift">
                      <span className="opening-dot" aria-hidden="true" />
                      <span className="opening-dot" aria-hidden="true" />
                      <span className="opening-dot" aria-hidden="true" />
                      <span className="opening-bubble">
                        <span className="opening-bubble-in">
                          <span className="opening-name">
                            <Icon aria-hidden="true" />
                            {destinationLabel(area)}
                          </span>
                          <span className="opening-says">{text.areas[area]}</span>
                        </span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        <div className="opening-explore">
          <Button
            variant="secondary"
            onClick={() => {
              onEnd('explore')
            }}
          >
            {text.explore}
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * The safe as a line drawing: a rounded square, the door's seam with a dial, a keyhole and a
 * handle, and a slim key. One stroke weight, round caps; the accent only on the key and on the
 * small light inside. The lines draw themselves on (stroke-dashoffset over a pathLength of 1).
 */
function SafeArt() {
  return (
    <div className="opening-safe-lean">
      <div className="opening-safe-rise">
        <div className="opening-safe-in">
          <svg className="opening-safe-body" viewBox="0 0 112 112" aria-hidden="true">
            <rect
              className="opening-line opening-draw opening-draw-body"
              x="7"
              y="7"
              width="98"
              height="98"
              rx="27"
              pathLength={1}
            />
            <rect
              className="opening-line opening-inside"
              x="22"
              y="22"
              width="68"
              height="68"
              rx="16"
            />
            <circle className="opening-light" cx="56" cy="56" r="3.5" />
          </svg>
          <div className="opening-door">
            <svg className="opening-door-art" viewBox="0 0 68 68" aria-hidden="true">
              <rect
                className="opening-line opening-draw opening-draw-door"
                x="0"
                y="0"
                width="68"
                height="68"
                rx="16"
                pathLength={1}
              />
              <g className="opening-dial">
                <circle
                  className="opening-line opening-draw opening-draw-dial"
                  cx="34"
                  cy="34"
                  r="12"
                  pathLength={1}
                />
              </g>
              <path
                className="opening-line opening-draw opening-draw-mark"
                d="M34 30.5v6"
                pathLength={1}
              />
              <path
                className="opening-line opening-draw opening-draw-mark"
                d="M58 28v12"
                pathLength={1}
              />
            </svg>
            <div className="opening-key">
              <div className="opening-key-x">
                <div className="opening-key-y">
                  <svg viewBox="0 0 46 14" aria-hidden="true">
                    <circle className="opening-key-line" cx="7" cy="7" r="5" />
                    <path className="opening-key-line" d="M12 7H42M35 7v4M39 7v3" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
