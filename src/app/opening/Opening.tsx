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
import { setOpeningShown } from '@/app/guides/guides'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import { navIcons } from '@/app/shell/NavList'
import { destinationLabel, destinationRoute, type Destination } from '@/app/shell/nav-model'
import { finishOpening, loadOpening } from './opening-state'
import './opening.css'

// The opening, once, after a vault is created on this device: a small safe in the middle of the
// screen, a key flies in, turns, the door springs open, and the areas of the app float out of it
// as clouds under "Por onde quer começar?". Choosing a cloud goes to that area (whose own guide
// then starts); "Explorar sozinho", "Pular" and Esc stay on Início. Início is already there behind
// it. The timings live in opening.css; SEQUENCE_MS is when the last cloud has settled.

const text = strings.opening

/** The areas, in the order the clouds come out. */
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

/** When the last cloud is in place, in full motion and in the still version. */
const SEQUENCE_MS = 2000
const STILL_SEQUENCE_MS = 700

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

function OpeningScene({ onEnd }: { onEnd: (choice: OpeningArea | 'explore') => void }) {
  const root = useRef<HTMLDivElement>(null)
  const safe = useRef<HTMLDivElement>(null)
  const skip = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const touched = useRef(false)
  const [still] = useState(() => !decorativeMotion())

  // Gone (after its fade): guides may start now.
  useEffect(
    () => () => {
      setOpeningShown(false)
    },
    [],
  )

  // Before the first paint: where the safe starts (the middle of the screen) and where each cloud
  // comes from (the safe), measured on the resting layout; then the sequence plays.
  useLayoutEffect(() => {
    const scene = root.current
    const box = safe.current
    const clouds = list.current
    if (scene === null || box === null || clouds === null) return
    if (!still) {
      const area = scene.getBoundingClientRect()
      const rect = box.getBoundingClientRect()
      const safeX = rect.left + rect.width / 2
      const safeY = rect.top + rect.height / 2
      const middle = area.top + Math.min(area.height, window.innerHeight) / 2
      scene.style.setProperty('--opening-shift', `${String(Math.max(0, middle - safeY))}px`)
      for (const item of clouds.querySelectorAll<HTMLElement>('.opening-cloud')) {
        const at = item.getBoundingClientRect()
        item.style.setProperty('--from-x', `${String(safeX - (at.left + at.width / 2))}px`)
        item.style.setProperty('--from-y', `${String(safeY - (at.top + at.height / 2))}px`)
      }
    }
    scene.dataset['play'] = still ? 'still' : 'full'
  }, [still])

  // Once the clouds are out, the keyboard goes to the first one, unless the person already moved.
  useEffect(() => {
    const timer = setTimeout(
      () => {
        if (touched.current || document.activeElement !== skip.current) return
        list.current?.querySelector<HTMLButtonElement>('.opening-cloud')?.focus()
      },
      still ? STILL_SEQUENCE_MS : SEQUENCE_MS,
    )
    return () => {
      clearTimeout(timer)
    }
  }, [still])

  function onArrows(event: KeyboardEvent<HTMLUListElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.opening-cloud')]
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

      <div className="opening-stage">
        <div ref={safe} className="opening-safe" aria-hidden="true">
          <SafeArt />
        </div>

        <RadixDialog.Title className="opening-question">{text.question}</RadixDialog.Title>

        <ul ref={list} className="opening-clouds" aria-label={text.question} onKeyDown={onArrows}>
          {OPENING_AREAS.map((area, index) => {
            const Icon = navIcons[area]
            return (
              <li key={area} className="opening-cloud-slot">
                <button
                  type="button"
                  className="opening-cloud"
                  style={{ '--n': index } as CSSProperties}
                  onClick={() => {
                    onEnd(area)
                  }}
                >
                  <span className="opening-cloud-float">
                    <CloudShape />
                    <span className="opening-cloud-body">
                      <span className="opening-cloud-name">
                        <Icon aria-hidden="true" />
                        {destinationLabel(area)}
                      </span>
                      <span className="opening-cloud-line">{text.areas[area]}</span>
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
 * The safe: a body with feet and a dark inside, a door with a dial and a keyhole that swings
 * open toward the viewer, the key that flies into the keyhole and turns, a glow inside and three
 * sparks as it opens. All in the theme's own colours.
 */
function SafeArt() {
  return (
    <div className="opening-safe-shift">
      <div className="opening-safe-in">
        <div className="opening-safe-squash">
          <svg className="opening-safe-body" viewBox="0 0 136 136" aria-hidden="true">
            <rect className="opening-ink" x="22" y="118" width="18" height="12" rx="4" />
            <rect className="opening-ink" x="96" y="118" width="18" height="12" rx="4" />
            <rect
              className="opening-safe-shell"
              x="5"
              y="5"
              width="126"
              height="116"
              rx="22"
              strokeWidth="4"
            />
            <rect className="opening-safe-inside" x="16" y="16" width="104" height="94" rx="12" />
          </svg>
          <svg className="opening-glow" viewBox="0 0 104 94" aria-hidden="true">
            <circle cx="52" cy="47" r="26" />
          </svg>
          <svg className="opening-sparks" viewBox="0 0 136 136" aria-hidden="true">
            <path className="opening-spark" d="M68 -14 V-30" />
            <path className="opening-spark" d="M28 -6 L18 -18" />
            <path className="opening-spark" d="M108 -6 L118 -18" />
          </svg>
          <div className="opening-door">
            <svg className="opening-door-face" viewBox="0 0 104 94" aria-hidden="true">
              <rect
                className="opening-door-panel"
                x="2"
                y="2"
                width="100"
                height="90"
                rx="11"
                strokeWidth="4"
              />
              <g className="opening-dial">
                <circle className="opening-dial-ring" cx="52" cy="47" r="23" strokeWidth="3" />
                <path
                  className="opening-dial-tick"
                  d="M52 18 V24 M52 70 V76 M23 47 H29 M75 47 H81"
                />
              </g>
              <circle className="opening-ink" cx="52" cy="43" r="6" />
              <path className="opening-ink" d="M48.5 45 H55.5 L57.5 56 H46.5 Z" />
              <rect className="opening-ink" x="88" y="34" width="6" height="26" rx="3" />
            </svg>
            <svg className="opening-door-back" viewBox="0 0 104 94" aria-hidden="true">
              <rect
                className="opening-door-panel"
                x="2"
                y="2"
                width="100"
                height="90"
                rx="11"
                strokeWidth="4"
              />
              <rect className="opening-door-gear" x="14" y="14" width="76" height="66" rx="8" />
            </svg>
            <div className="opening-key">
              <svg viewBox="0 0 64 24" aria-hidden="true">
                <path
                  className="opening-key-shape"
                  fillRule="evenodd"
                  d="M12 2a10 10 0 1 1 0 20a10 10 0 0 1 0-20zm0 6a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM20 9.5h40.5a2.5 2.5 0 0 1 0 5H58v7.5h-5v-7.5h-3v5.5h-5v-5.5H20z"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** A puffy cloud, stretched to the button; its outline is the button's edge and focus ring. */
function CloudShape() {
  return (
    <svg
      className="opening-cloud-shape"
      viewBox="0 0 220 140"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        vectorEffect="non-scaling-stroke"
        d="M30 132C14 132 6 121 6 106V84C6 68 17 58 32 58C33 40 49 29 68 33C76 14 99 5 120 11C137 3 162 10 169 30C188 28 206 41 208 58C213 64 214 72 214 84V106C214 121 206 132 190 132Z"
      />
    </svg>
  )
}
