/**
 * The screenshots of the app. They are real captures of the production build over a synthetic
 * demo vault, made by tools/shots/capture.ts into src/assets/shots/ and described by its
 * manifest.json (file, screen, theme, size in device pixels, scale, description used as alt text,
 * whether it is a crop). This module only reads them; it never draws a picture of the app.
 *
 * A page asks for a screenshot by file name (shot('notas-editor.png')). Asking for a file that is
 * not in the manifest fails the build: a page never ships with a missing picture.
 */
import type { ImageMetadata } from 'astro'
import fallbackIcon from '@/assets/brand/icon.png'

interface Entry {
  file: string
  screen: string
  theme: string
  width: number
  height: number
  scale: number
  description: string
  crop: boolean
}

export interface Shot {
  file: string
  image: ImageMetadata
  /** Alt text: what the picture shows, from the manifest. */
  alt: string
  screen: string
  theme: string
  crop: boolean
  /** The size the capture had on screen, in CSS pixels (device pixels ÷ scale). */
  cssWidth: number
  cssHeight: number
}

const manifests = import.meta.glob<Entry[]>('../assets/shots/manifest.json', {
  eager: true,
  import: 'default',
})
const images = import.meta.glob<ImageMetadata>('../assets/shots/*.{png,jpg,jpeg,webp}', {
  eager: true,
  import: 'default',
})

const manifest: Entry[] = Object.values(manifests)[0] ?? []
const byFile = new Map(manifest.map((entry) => [entry.file, entry]))

function imageFor(file: string): ImageMetadata | undefined {
  return images[`../assets/shots/${file}`]
}

/** While the captures are being made, development builds show the app icon in their place. */
const allowMissing = import.meta.env.DEV || process.env.ALLOW_MISSING_SHOTS === '1'

export function hasShot(file: string): boolean {
  return byFile.has(file) && imageFor(file) !== undefined
}

/**
 * The dark-theme capture of a screen, when one exists (`x--light.png` → `x--dark.png`). Pictures
 * that pass it as `dark` switch with the system; a capture made later is picked up by the next build.
 */
export function darkOf(file: string): string | undefined {
  const candidate = file.replace(/--light\.png$/, '--dark.png')
  return candidate !== file && hasShot(candidate) ? candidate : undefined
}

export function shot(file: string): Shot {
  const entry = byFile.get(file)
  const image = imageFor(file)
  if (!entry || !image) {
    if (allowMissing) {
      return {
        file,
        image: fallbackIcon,
        alt: `Captura pendente: ${file}`,
        screen: 'pendente',
        theme: 'light',
        crop: true,
        cssWidth: 256,
        cssHeight: 256,
      }
    }
    throw new Error(
      `Captura ausente: ${file}. Ela precisa estar em src/assets/shots/ e no manifest.json.`,
    )
  }
  return {
    file,
    image,
    alt: entry.description,
    screen: entry.screen,
    theme: entry.theme,
    crop: entry.crop,
    cssWidth: Math.round(entry.width / (entry.scale || 1)),
    cssHeight: Math.round(entry.height / (entry.scale || 1)),
  }
}

/** All captures, in the manifest's order (for the review page and the checks). */
export function allShots(): Shot[] {
  return manifest.map((entry) => shot(entry.file))
}

/**
 * Pictures with a fixed job across the site. Change a role here and every place that uses it
 * follows.
 */
const ROLES = {
  /** The sharing card for every page (cropped to 1200×630 from the top). */
  og: 'inicio--light.png',
} as const

export function shotForRole(role: keyof typeof ROLES): Shot {
  return shot(ROLES[role])
}
