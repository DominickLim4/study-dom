import type { CSSProperties, ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { InlineMarkdown } from '@/ui'
import type { DeckMedia } from '@/vault'
import { plainText } from './data'
import { PackImage } from './media'
import { decksStrings as text } from './strings'

export type Side = 'front' | 'back'

/** One side of a card: its image above its text; either may be absent. */
export function CardSide({
  dir,
  side,
  words,
  image,
}: {
  dir: VaultPath
  side: Side
  words: string
  image: DeckMedia | string | undefined
}) {
  const alt = words.trim() === '' ? text.image.generic[side] : plainText(words)
  return (
    <div className="dk-side" data-has-image={image !== undefined || undefined}>
      {image === undefined ? null : (
        <PackImage dir={dir} media={image} alt={alt} className="dk-side-image" />
      )}
      {words.trim() === '' ? null : (
        <p className="dk-side-text">
          <InlineMarkdown text={words} />
        </p>
      )}
    </div>
  )
}

/**
 * A card that turns over: both sides are drawn, back to back; `flipped` shows the back. The hidden
 * side is inert and hidden from assistive technology. Under reduced motion the sides cross-fade in
 * place instead of turning (decks.css).
 */
export function FlipCard({
  flipped,
  front,
  back,
  hue,
  className,
  label,
}: {
  flipped: boolean
  front: ReactNode
  back: ReactNode
  /** The pack's hue variable, for the card's edge. */
  hue: CSSProperties
  className?: string
  label?: { front: string; back: string }
}) {
  return (
    <div
      className={['dk-flip', className].filter(Boolean).join(' ')}
      data-flipped={flipped || undefined}
      style={hue}
    >
      <div className="dk-flip-inner">
        <div className="dk-face" data-side="front" inert={flipped} aria-hidden={flipped}>
          {label === undefined ? null : <span className="dk-face-label">{label.front}</span>}
          {front}
        </div>
        <div className="dk-face" data-side="back" inert={!flipped} aria-hidden={!flipped}>
          {label === undefined ? null : <span className="dk-face-label">{label.back}</span>}
          {back}
        </div>
      </div>
    </div>
  )
}
