import { useRef, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { Meter } from '@/ui'
import type { IndexedDeck } from '@/vault'
import { monogram, packHue } from './data'
import { PackImage } from './media'
import { decorativeMotion } from '@/ui/motion'
import { decksStrings as text } from './strings'

/** The hue's variable, which every theme defines. */
export function hueStyle(deck: Pick<IndexedDeck, 'color' | 'id' | 'dir'>): CSSProperties {
  return { '--pack-hue': `var(--${packHue(deck)})` } as CSSProperties
}

/**
 * The pack itself, drawn as a sealed booster: crimped top and bottom, a face with the cover (or a
 * pattern and the title's monogram in the pack's hue), and the count of cards on a seal. Purely
 * visual: the words are said by whatever holds it.
 */
export function PackArt({ deck, size }: { deck: IndexedDeck; size: 'tile' | 'hero' }) {
  const cover = deck.cover
  return (
    <div className="dk-pack" data-size={size} style={hueStyle(deck)} aria-hidden="true">
      <span className="dk-pack-crimp" data-edge="top" />
      <span className="dk-pack-face">
        {cover === undefined ? (
          <span className="dk-pack-monogram">{monogram(deck.title)}</span>
        ) : (
          <PackImage dir={deck.dir} media={cover} alt="" className="dk-pack-cover" quiet />
        )}
        <span className="dk-pack-seal">
          <span className="dk-pack-seal-count">{deck.cards}</span>
        </span>
      </span>
      <span className="dk-pack-band">
        <span className="dk-pack-band-title">{deck.title}</span>
      </span>
      <span className="dk-pack-crimp" data-edge="bottom" />
    </div>
  )
}

/** How long the pack's top takes to tear open before its screen comes. */
const OPENING_MS = 220

function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/**
 * A pack in the collection: a real link to the pack's screen (open beside with the modifier),
 * leaning toward the pointer while it is over it, and tearing open on a plain click before the
 * screen changes. Under reduced motion, or with decorations off, it neither leans nor tears: the
 * screen changes at once.
 */
export function PackTile({
  deck,
  place,
  href,
  index,
  enter,
  onOpen,
}: {
  deck: IndexedDeck
  /** The categories shown under it (those below the level the collection shows). */
  place: readonly string[]
  href: string
  /** Its place in the grid, for the staggered entrance. */
  index: number
  /** Play the entrance (once a session). */
  enter: boolean
  onOpen: (beside: boolean) => void
}) {
  const ref = useRef<HTMLAnchorElement>(null)
  const opening = useRef(false)

  const lean = (event: PointerEvent<HTMLAnchorElement>) => {
    const element = ref.current
    if (element === null || event.pointerType !== 'mouse' || !decorativeMotion()) return
    const box = element.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width - 0.5
    const y = (event.clientY - box.top) / box.height - 0.5
    element.style.setProperty('--tilt-x', `${(-y * 8).toFixed(2)}deg`)
    element.style.setProperty('--tilt-y', `${(x * 10).toFixed(2)}deg`)
  }
  const settle = () => {
    ref.current?.style.removeProperty('--tilt-x')
    ref.current?.style.removeProperty('--tilt-y')
  }

  const label = [
    deck.title,
    deck.categories.length === 0 ? null : deck.categories.join(' › '),
    text.cards(deck.cards),
    deck.due > 0 ? text.dueToday(deck.due) : null,
    deck.fresh > 0 ? text.fresh(deck.fresh) : null,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <li
      className="dk-tile"
      data-enter={enter || undefined}
      style={{ ...hueStyle(deck), '--i': Math.min(index, 12) } as CSSProperties}
    >
      <a
        ref={ref}
        className="dk-tile-link"
        href={href}
        aria-label={label}
        onPointerMove={lean}
        onPointerLeave={settle}
        onClick={(event) => {
          event.preventDefault()
          if (opening.current) return
          if (!plainClick(event)) {
            onOpen(true)
            return
          }
          if (!decorativeMotion()) {
            onOpen(false)
            return
          }
          opening.current = true
          settle()
          ref.current?.setAttribute('data-opening', '')
          window.setTimeout(() => {
            opening.current = false
            ref.current?.removeAttribute('data-opening')
            onOpen(false)
          }, OPENING_MS)
        }}
      >
        <PackArt deck={deck} size="tile" />
      </a>
      <div className="dk-tile-meta" aria-hidden="true">
        {place.length === 0 ? null : <span className="dk-tile-path">{place.join(' › ')}</span>}
        <span className="dk-tile-counts">
          <span>{text.cards(deck.cards)}</span>
          {deck.due > 0 ? <span className="dk-due">{text.dueToday(deck.due)}</span> : null}
          {deck.fresh > 0 ? <span>{text.fresh(deck.fresh)}</span> : null}
        </span>
      </div>
      <Meter
        label={text.masteryOf(deck.title)}
        value={deck.mastered}
        max={Math.max(deck.cards, 1)}
        valueText={text.masteryText(deck.mastered, deck.cards)}
      />
    </li>
  )
}
