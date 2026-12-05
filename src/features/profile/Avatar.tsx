import { UserRound } from 'lucide-react'
import { useState } from 'react'
import type { AvatarImage } from '@/session/profile'
import { initials } from './model'
import './avatar.css'

export interface AvatarProps {
  image: AvatarImage
  name: string
  /** 'sm' 20px (the sidebar chip), 'md' 64px (the editor's preview), 'lg' 96px (the header). */
  size: 'sm' | 'md' | 'lg'
  /** An image chosen in the editor and not saved yet, shown instead of `image`. */
  preview?: string | null
  className?: string
}

/**
 * The avatar: the image when there is one (always through an <img>, so an SVG runs nothing), else
 * the initials on the theme's accent, else a quiet figure; also when the image cannot be drawn. Decorative: the name beside it says who.
 */
export function Avatar({ image, name, size, preview, className }: AvatarProps) {
  const chosen = preview ?? (image.status === 'ready' ? image.url : null)
  // An image the browser cannot draw (it starts right and is broken inside) falls back too.
  const [broken, setBroken] = useState<string | null>(null)
  const url = chosen !== null && chosen !== broken ? chosen : null
  const letters = initials(name)
  return (
    <span
      className={['pf-avatar', className].filter(Boolean).join(' ')}
      data-size={size}
      data-kind={url !== null ? 'image' : letters === '' ? 'empty' : 'monogram'}
      aria-hidden="true"
    >
      {url !== null ? (
        <img
          src={url}
          alt=""
          draggable={false}
          onError={() => {
            setBroken(url)
          }}
        />
      ) : letters === '' ? (
        <UserRound />
      ) : (
        <span className="pf-avatar-letters">{letters}</span>
      )}
    </span>
  )
}
