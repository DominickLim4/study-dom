import { ImagePlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { BannerFocus, BannerImage } from '@/session/profile'
import { Button } from '@/ui'
import { PATTERN_BOX, bannerPattern, objectPosition } from './banner-model'
import { profileStrings } from './strings'

const text = profileStrings.banner

/**
 * The pattern drawn when there is no banner image (or it cannot be shown): one thin wave per hue
 * of the theme on the panel tone, faintly tinted by the accent, all painted with the theme's own
 * colours, so it follows every theme, created ones included. Decorative.
 */
export function BannerPattern({ seed }: { seed: string }) {
  const waves = useMemo(() => bannerPattern(seed), [seed])
  const { width, height } = PATTERN_BOX
  return (
    <svg
      className="pf-banner-pattern"
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {waves.map((wave) => (
        <path key={wave.hue} className="pf-wave pf-wave-line" data-hue={wave.hue} d={wave.d} />
      ))}
    </svg>
  )
}

export interface BannerPictureProps {
  image: BannerImage
  focus: BannerFocus
  /** Seeds the pattern shown without an image. */
  seed: string
  /** An image chosen and not saved yet, shown instead of `image`. */
  preview?: string | null
  className?: string
}

/**
 * The banner's picture: the image cropped around its focal point (always through an <img>, so an
 * SVG runs nothing), or the pattern when there is none, it is refused (too large, not what its
 * name says), it cannot be read, or the browser cannot draw it. Never breaks what is around it.
 */
export function BannerPicture({ image, focus, seed, preview, className }: BannerPictureProps) {
  const url = preview ?? (image.status === 'ready' ? image.url : null)
  // The URL the browser could not draw (a file that starts right and is broken inside).
  const [broken, setBroken] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const shown = url !== null && url !== broken ? url : null
  return (
    <div
      className={['pf-banner-picture', className].filter(Boolean).join(' ')}
      data-kind={shown === null ? 'pattern' : 'image'}
    >
      {shown === null ? (
        <BannerPattern seed={seed} />
      ) : (
        <img
          key={shown}
          src={shown}
          alt=""
          draggable={false}
          decoding="async"
          data-loaded={loaded === shown ? '' : undefined}
          style={{ objectPosition: objectPosition(focus) }}
          onLoad={() => {
            setLoaded(shown)
          }}
          onError={() => {
            setBroken(shown)
          }}
        />
      )}
    </div>
  )
}

export interface ProfileBannerProps {
  image: BannerImage
  focus: BannerFocus
  seed: string
  onEdit: () => void
}

/** The banner at the top of Perfil, with the button that adds or adjusts it. */
export function ProfileBanner({ image, focus, seed, onEdit }: ProfileBannerProps) {
  const hasFile = image.status === 'ready' || image.status === 'problem'
  return (
    <div className="pf-banner pf-enter" data-tour="profile-banner">
      <BannerPicture image={image} focus={focus} seed={seed} />
      <Button
        size="sm"
        icon={<ImagePlus />}
        collapsible
        className="pf-banner-edit"
        onClick={onEdit}
      >
        {hasFile ? text.adjust : text.add}
      </Button>
    </div>
  )
}
