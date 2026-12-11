import { Dialog as RadixDialog } from 'radix-ui'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import type { LocalStore } from '@/platform/types'
import { Button } from '@/ui'
import { decorativeMotion } from '@/ui/motion'
import { isOpeningShown, setOpeningShown } from '@/app/guides/guides'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import { getModules } from '@/kernel'
import { areaIcon, areaLabel, areaRoute, type AppAreaId, type AreaId } from '@/app/shell/nav-model'
import { useNavLayout } from '@/app/shell/nav-layout'
import { finishOpening, loadOpening } from './opening-state'
import './opening.css'

// The opening, once, after a vault is created on this device: a vault door draws itself in the
// middle of the screen, a key glides into it, the handle turns, the door swings open, the vault
// eases up, and the areas of the app appear as thought balloons whose trails lead back to it, under
// "Por onde quer começar?". Choosing a balloon hands off to that area (whose own guide then
// starts): the rest recedes, the chosen balloon comes to the middle, the area loads behind the
// still opaque layer, and the layer opens onto it. "Explorar sozinho", "Pular" and Esc hand off
// the same way, softer, to Início. The sequence's timings live in opening.css (SEQUENCE_MS is when
// the last balloon has arrived); the hand-off's, in HANDOFF below.

const text = strings.opening

/** The app's own areas the opening offers, at 10, 20, … so a module's balloon can go between. */
const APP_OPENING: readonly { area: keyof typeof text.areas & AppAreaId; order: number }[] = [
  { area: 'notes', order: 10 },
  { area: 'courses', order: 20 },
  { area: 'tracks', order: 30 },
  { area: 'decks', order: 40 },
  { area: 'problems', order: 50 },
  { area: 'tasks', order: 60 },
]

/** A balloon: its area and what the area is for. */
export interface OpeningBalloon {
  area: AreaId
  text: string
}

/**
 * The balloons in the order they appear: the app's areas and the modules in use that declare one
 * (`nav.opening`), each at its order (a tie: the app's first, then by id). Read when called.
 */
export function openingBalloons(): readonly OpeningBalloon[] {
  const placed: Placed[] = APP_OPENING.map(({ area, order }) => ({
    area,
    text: text.areas[area],
    order,
    app: true,
  }))
  for (const definition of getModules().modules) {
    const opening = definition.nav?.opening
    if (opening === undefined) continue
    placed.push({ area: definition.id, text: opening.text, order: opening.order, app: false })
  }
  return placed.sort(byOrder).map(({ area, text: says }) => ({ area, text: says }))
}

interface Placed extends OpeningBalloon {
  order: number
  app: boolean
}

function byOrder(a: Placed, b: Placed): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.app !== b.app) return a.app ? -1 : 1
  return a.area < b.area ? -1 : a.area > b.area ? 1 : 0
}

/** When the last balloon is in place, in full motion and in the still version. */
const SEQUENCE_MS = 4500
const STILL_SEQUENCE_MS = 800

const PHONE = '(max-width: 640px)'

/** A balloon's trail, from the balloon toward the safe: distance from its edge and size, in px. */
const TRAIL = [
  { at: 40, size: 6 },
  { at: 25, size: 9.5 },
  { at: 8, size: 14 },
] as const

type Phase = 'waiting' | 'open' | 'closed'
/** A balloon's area, or 'explore' (Explorar sozinho, Pular, Esc): Início. */
type Choice = { area: AreaId } | 'explore'

const NO_AREAS: ReadonlySet<string> = new Set()

/** The opening over the open vault: it offers only the areas shown in its navigation. */
export function VaultOpening({ local }: { local: LocalStore }) {
  const { hidden } = useNavLayout()
  return <Opening local={local} hidden={hidden} />
}

/**
 * Plays the opening when this device asked for it; renders nothing otherwise. `hidden`: the areas
 * hidden from the navigation, which it does not offer.
 */
export function Opening({
  local,
  hidden = NO_AREAS,
}: {
  local: LocalStore
  hidden?: ReadonlySet<string>
}) {
  // Creating the vault, or the app starting with an opening still to play, already said it is
  // coming: then it covers the app from its very first frame, and the device only confirms.
  const [phase, setPhase] = useState<Phase>(() => (isOpeningShown() ? 'open' : 'waiting'))
  const ending = useRef<Choice | null>(null)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    void loadOpening(local).then((show) => {
      if (!alive) return
      if (show) {
        setOpeningShown(true)
        if (ending.current === null) setPhase('open')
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

  function end(choice: Choice) {
    if (ending.current !== null) return
    ending.current = choice
    void finishOpening(local)
    const content = layer.current
    if (content === null || !decorativeMotion()) {
      // Still: the area loads behind the layer while it fades away.
      if (choice !== 'explore') navigate(areaRoute(choice.area))
      setPhase('closed')
      return
    }
    void handOff(content, choice).then(() => {
      setPhase('closed')
    })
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
          ref={layer}
          className="opening"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusScreen()
          }}
        >
          <OpeningScene
            balloons={openingBalloons().filter(({ area }) => !hidden.has(area))}
            onEnd={end}
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

// ---- the hand-off ------------------------------------------------------------------------------

const EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)'
const QUINT = 'cubic-bezier(0.22, 1, 0.36, 1)'
/** The chosen balloon passing through the screen: it gathers speed, then lets go. */
const THROUGH = 'cubic-bezier(0.33, 0, 0.67, 1)'

/**
 * The hand-off, in ms: to an area, and (softer, shorter) to Início. `reveal` is when the layer
 * starts to open (later if the area is not there yet), `fade` how long it takes.
 */
const HANDOFF = {
  area: { recede: 400, gather: 600, navigate: 240, reveal: 400, fade: 600, zoom: 540, rise: 760 },
  home: { recede: 380, gather: 0, navigate: 0, reveal: 260, fade: 540, zoom: 0, rise: 700 },
} as const

/** How long the area may take to load behind the layer before it opens anyway. */
const AREA_WAIT_MS = 600

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

function screenTitle(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.app-sheet [data-pane-id] h1')
}

/**
 * From the choice to the screen behind, about a second: everything but the chosen balloon recedes
 * (fading, a little smaller, drifting away from it, nearest first); the balloon comes to the
 * middle and turns accent; the area loads behind the opaque layer; then the balloon passes through
 * the screen while the layer fades and the sheet rises into place. Only transform and opacity.
 */
async function handOff(layer: HTMLElement, choice: Choice): Promise<void> {
  const time = choice === 'explore' ? HANDOFF.home : HANDOFF.area
  const start = performance.now()
  layer.dataset['leaving'] = ''
  const balloon =
    choice === 'explore'
      ? null
      : layer.querySelector<HTMLElement>(`.opening-balloon[data-area='${choice.area}']`)
  const chosen = balloon?.closest<HTMLElement>('.opening-slot') ?? null
  if (balloon !== null) balloon.dataset['chosen'] = ''

  // Where things recede from: the chosen balloon, or the middle of the screen.
  const from = chosen?.getBoundingClientRect()
  const fromX = from === undefined ? window.innerWidth / 2 : from.left + from.width / 2
  const fromY = from === undefined ? window.innerHeight / 2 : from.top + from.height / 2

  const parts = [
    ...layer.querySelectorAll<HTMLElement>(
      '.opening-bar, .opening-safe, .opening-heading, .opening-slot, .opening-explore',
    ),
  ].filter((part) => part !== chosen)
  layer.querySelector('.opening-wash')?.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: time.recede + 200,
    easing: QUINT,
    fill: 'forwards',
  })
  for (const part of parts) {
    const box = part.getBoundingClientRect()
    const dx = box.left + box.width / 2 - fromX
    const dy = box.top + box.height / 2 - fromY
    const distance = Math.hypot(dx, dy) || 1
    const push = 18
    part.animate(
      [
        { opacity: 1, transform: 'none' },
        {
          opacity: 0,
          transform: `translate(${((dx / distance) * push).toFixed(1)}px, ${((dy / distance) * push).toFixed(1)}px) scale(0.96)`,
        },
      ],
      {
        duration: time.recede,
        delay: Math.min(120, distance * 0.12),
        easing: EXPO,
        fill: 'forwards',
      },
    )
  }

  let toMiddle = 'none'
  if (chosen !== null && from !== undefined) {
    const dx = window.innerWidth / 2 - fromX
    const dy = window.innerHeight / 2 - fromY
    toMiddle = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`
    chosen.animate([{ transform: 'none' }, { transform: `${toMiddle} scale(1.06)` }], {
      duration: time.gather,
      easing: EXPO,
      fill: 'forwards',
    })
    // Its trail let go of the vault, which is gone.
    for (const dot of chosen.querySelectorAll<HTMLElement>('.opening-dot')) {
      dot.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 260,
        easing: QUINT,
        fill: 'forwards',
      })
    }
  }

  // The area loads behind the layer, which is still opaque.
  if (choice !== 'explore') {
    await wait(time.navigate)
    const before = screenTitle()
    navigate(areaRoute(choice.area))
    const started = performance.now()
    await nextFrame()
    while (performance.now() - started < AREA_WAIT_MS) {
      const title = screenTitle()
      if (title !== null && title !== before) break
      await nextFrame()
    }
  }
  // The reveal starts while the balloon is still settling, or once the area is there.
  const until = time.reveal - (performance.now() - start)
  if (until > 0) await wait(until)

  // The reveal: through the balloon, onto the screen.
  if (chosen !== null) {
    chosen.animate(
      [
        { opacity: 1, transform: `${toMiddle} scale(1.06)` },
        { opacity: 0, transform: `${toMiddle} scale(1.6)` },
      ],
      { duration: time.zoom, easing: THROUGH, fill: 'forwards' },
    )
  }
  const sheet = document.querySelector<HTMLElement>('.app-sheet')
  sheet?.animate(
    [
      { opacity: 0, transform: 'translateY(18px) scale(0.985)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: time.rise, delay: 60, easing: EXPO, fill: 'backwards' },
  )
  const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: time.fade,
    delay: chosen === null ? 0 : 60,
    easing: QUINT,
    fill: 'forwards',
  })
  await fade.finished.catch(() => undefined)
  // Gone at once on close: the fade above was its exit.
  layer.dataset['handed'] = ''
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

function OpeningScene({
  balloons: areas,
  onEnd,
}: {
  balloons: readonly OpeningBalloon[]
  onEnd: (choice: Choice) => void
}) {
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
          {areas.map(({ area, text: says }, index) => {
            const Icon = areaIcon(area)
            return (
              <li key={area} className="opening-slot">
                <button
                  type="button"
                  className="opening-balloon"
                  data-area={area}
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
                    onEnd({ area })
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
                            {areaLabel(area)}
                          </span>
                          <span className="opening-says">{says}</span>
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
 * The vault and its key: Lucide's `vault` and `key-round` (the same path data, ISC), drawn as
 * parts so each can move on its own. Behind the door, the doorway and a soft light; the door is the
 * whole vault face. One stroke weight, round caps and joins; the accent only on the key, the
 * wheel's pulse and the light.
 */
function SafeArt() {
  return (
    <div className="opening-safe-scale">
      <div className="opening-safe-rise">
        <svg className="opening-vault-back" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
        </svg>
        <div className="opening-glow" aria-hidden="true" />
        <svg className="opening-vault-door" viewBox="0 0 24 24" aria-hidden="true">
          <rect className="opening-door-fill" x="3" y="3" width="18" height="18" rx="2" />
          <rect
            className="opening-door-face opening-draw"
            x="3"
            y="3"
            width="18"
            height="18"
            rx="2"
            pathLength={1}
          />
          <g className="opening-bolt-tl">
            <circle className="opening-bolt" cx="7.5" cy="7.5" r=".5" />
          </g>
          <g className="opening-bolt-tr">
            <circle className="opening-bolt" cx="16.5" cy="7.5" r=".5" />
          </g>
          <g className="opening-bolt-bl">
            <circle className="opening-bolt" cx="7.5" cy="16.5" r=".5" />
          </g>
          <g className="opening-bolt-br">
            <circle className="opening-bolt" cx="16.5" cy="16.5" r=".5" />
          </g>
          <g className="opening-handle">
            <path className="opening-draw opening-draw-spoke" d="m7.9 7.9 2.7 2.7" pathLength={1} />
            <path
              className="opening-draw opening-draw-spoke"
              d="m13.4 10.6 2.7-2.7"
              pathLength={1}
            />
            <path
              className="opening-draw opening-draw-spoke"
              d="m7.9 16.1 2.7-2.7"
              pathLength={1}
            />
            <path
              className="opening-draw opening-draw-spoke"
              d="m13.4 13.4 2.7 2.7"
              pathLength={1}
            />
            <g className="opening-wheel">
              <circle
                className="opening-draw opening-draw-wheel"
                cx="12"
                cy="12"
                r="2"
                pathLength={1}
              />
            </g>
            <circle className="opening-ring" cx="12" cy="12" r="2" />
          </g>
        </svg>
        <svg className="opening-key" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
          <circle className="opening-key-dot" cx="16.5" cy="7.5" r=".5" />
        </svg>
      </div>
    </div>
  )
}
