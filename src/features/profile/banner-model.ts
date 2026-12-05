import { PROFILE_LIMITS, type BannerFocus } from '@/session/profile'
import { deckMediaType, hasDeckMediaSignature, type DeckMediaType } from '@/vault/deck-format'
import { HUES, type Hue } from '@/vault/hues'

// What the banner's screen parts compute: where a pointer or a key puts the focal point, how the
// image is placed from it, whether a chosen file may become the banner (the vault's own checks,
// made as it is chosen), and the pattern drawn when there is no image.

const round = (value: number) => Math.round(value * 1000) / 1000
const clamp = (value: number) => Math.min(1, Math.max(0, value))

export interface FrameRect {
  left: number
  top: number
  width: number
  height: number
}

/** The focal point under a pointer at (x, y) in a frame showing the whole image; edges hold. */
export function focusFromPoint(rect: FrameRect, x: number, y: number): BannerFocus {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 }
  return {
    x: round(clamp((x - rect.left) / rect.width)),
    y: round(clamp((y - rect.top) / rect.height)),
  }
}

const DEFAULT_RATIO = 16 / 9
const MIN_RATIO = 0.5
const MAX_RATIO = 6

/**
 * The shape (width / height) of the frame the adjuster shows the whole image in: the image's own,
 * kept between a tall half and a wide six so the frame stays usable; wide when the image says no
 * size (an SVG without one, or one not loaded yet).
 */
export function frameRatio(width: number, height: number): number {
  const ratio = width / height
  if (!Number.isFinite(ratio) || ratio <= 0) return DEFAULT_RATIO
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio))
}

const SMALL_STEP = 0.01
const BIG_STEP = 0.1

/**
 * The focal point after a key: arrows move it a hundredth (a tenth with Shift), Home puts it back
 * in the centre. Null for any other key, which the caller leaves to the browser.
 */
export function nudgeFocus(focus: BannerFocus, key: string, big: boolean): BannerFocus | null {
  const step = big ? BIG_STEP : SMALL_STEP
  const move = (dx: number, dy: number) => ({
    x: round(clamp(focus.x + dx)),
    y: round(clamp(focus.y + dy)),
  })
  switch (key) {
    case 'ArrowLeft':
      return move(-step, 0)
    case 'ArrowRight':
      return move(step, 0)
    case 'ArrowUp':
      return move(0, -step)
    case 'ArrowDown':
      return move(0, step)
    case 'Home':
      return { x: 0.5, y: 0.5 }
    default:
      return null
  }
}

const percent = (value: number) => `${String(Math.round(value * 1000) / 10)}%`

/** The CSS object-position that keeps the focal point in view when the image is cropped. */
export function objectPosition(focus: BannerFocus): string {
  return `${percent(focus.x)} ${percent(focus.y)}`
}

export type BannerChoice =
  { ok: true; type: DeckMediaType } | { ok: false; problem: 'type' | 'too-large' | 'content' }

/**
 * Whether a chosen file may become the banner, by the vault's rules: the type its name says (the
 * browser's own guess is never used), the size, then the first bytes. The vault checks again
 * before writing; this only lets the dialog say it at once.
 */
export function bannerChoice(
  bytes: Uint8Array,
  fileName: string,
  maxBytes: number = PROFILE_LIMITS.bannerBytes,
): BannerChoice {
  const type = deckMediaType(fileName)
  if (type === null) return { ok: false, problem: 'type' }
  if (bytes.length > maxBytes) return { ok: false, problem: 'too-large' }
  if (!hasDeckMediaSignature(fileName, bytes)) return { ok: false, problem: 'content' }
  return { ok: true, type }
}

/** The box the pattern is drawn in; the screen crops it to the banner's shape. */
export const PATTERN_BOX = { width: 1200, height: 240 } as const

export interface PatternWave {
  hue: Hue
  /** An SVG path, numbers and commands only. */
  d: string
}

/** A small deterministic generator (mulberry32) seeded by the text's FNV-1a hash. */
function generator(seed: string): () => number {
  let hash = 0x811c9dc5
  for (const char of seed) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193)
  }
  let state = hash >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const one = (value: number) => String(Math.round(value * 10) / 10)

/**
 * The banner without an image: one gentle wave per hue of the theme, stacked down the box, their
 * order, height, length and phase from `seed` (the person's name), so each profile has its own
 * and it never changes between visits. Colours are hue names; the screen paints them from the
 * theme, so the pattern follows every theme, created ones included.
 */
export function bannerPattern(seed: string): PatternWave[] {
  const random = generator(seed)
  const hues = HUES.map((hue) => ({ hue, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map(({ hue }) => hue)
  const gap = PATTERN_BOX.height / (hues.length + 1)
  return hues.map((hue, index) => {
    const base = gap * (index + 1)
    const amplitude = 6 + random() * 10
    const half = 120 + random() * 70
    let x = -random() * 190
    let up = random() < 0.5
    let y = base + (up ? -amplitude : amplitude)
    const parts = [`M${one(x)},${one(y)}`]
    while (x < PATTERN_BOX.width) {
      const next = x + half
      up = !up
      const nextY = base + (up ? -amplitude : amplitude)
      parts.push(
        `C${one(x + half / 2)},${one(y)} ${one(next - half / 2)},${one(nextY)} ${one(next)},${one(nextY)}`,
      )
      x = next
      y = nextY
    }
    return { hue, d: parts.join(' ') }
  })
}
