import { ImageOff } from 'lucide-react'
import type { VaultPath } from '@/platform/types'
import { useDeckImage } from '@/session/decks'
import { Spinner } from '@/ui'
import type { DeckMedia } from '@/vault'
import { decksStrings as text } from './strings'

export interface PackImageProps {
  /** The pack's folder: image paths are relative to it. */
  dir: VaultPath
  /** The image as the index checked it, or a path just stored (as written in the card). */
  media: DeckMedia | string
  alt: string
  className?: string
  /** Leaves out the problem's words (a thumbnail shows only the mark). */
  quiet?: boolean
}

/**
 * An image of a pack, always as an <img> with an object URL of its checked bytes: an SVG is never
 * put into the page as markup. A GIF animates as any <img> does. A problem the index already found
 * (or one found on reading) takes the image's place, in words.
 */
export function PackImage({ dir, media, alt, className, quiet = false }: PackImageProps) {
  const known = typeof media === 'string' ? null : (media.problem ?? null)
  const ref = typeof media === 'string' ? media : media.ref
  const image = useDeckImage(dir, known === null ? ref : null)
  const classes = ['dk-image', className].filter(Boolean).join(' ')
  const problem = known ?? (image.status === 'problem' ? image.problem : null)
  if (problem !== null || image.status === 'error') {
    const words = problem === null ? text.image.failed : text.image.problem[problem.code]
    return (
      <span className={classes} data-state="problem" role="img" aria-label={words}>
        <ImageOff aria-hidden="true" />
        {quiet ? null : <span className="dk-image-problem">{words}</span>}
      </span>
    )
  }
  if (image.status !== 'ready') {
    return (
      <span className={classes} data-state="loading">
        <Spinner size={14} label={quiet ? null : text.image.loading} />
      </span>
    )
  }
  return (
    <span className={classes} data-state="ready">
      <img src={image.url} alt={alt} draggable={false} decoding="async" />
    </span>
  )
}
