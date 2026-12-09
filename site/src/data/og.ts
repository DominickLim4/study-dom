/**
 * The sharing card (Open Graph / Twitter): a real screenshot of the app, cropped to 1200×630 at
 * build time. Which screenshot is chosen in src/data/shots.ts (the 'og' role).
 */
import { getImage } from 'astro:assets'
import { SITE_ORIGIN } from '@/config'
import { shotForRole } from '@/data/shots'

export interface OgImage {
  url: string
  width: number
  height: number
  alt: string
}

let cached: Promise<OgImage> | null = null

export function ogImage(): Promise<OgImage> {
  cached ??= (async () => {
    const source = shotForRole('og')
    const image = await getImage({
      src: source.image,
      width: 1200,
      height: 630,
      fit: 'cover',
      position: 'top',
      format: 'png',
    })
    // image.src already carries the base ('/study-dom/_astro/…'); the card needs the full address.
    const url = /^https?:/.test(image.src) ? image.src : `${SITE_ORIGIN}${image.src}`
    return { url, width: 1200, height: 630, alt: source.alt }
  })()
  return cached
}
