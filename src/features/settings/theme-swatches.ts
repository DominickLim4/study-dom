import type { ColorScheme, FaceId } from '@/ui'

// What the creator suggests: papers and accents for each scheme (a custom colour is always a click
// away), and pairings of faces that suit each other. Every suggested accent reads on every
// suggested paper of its scheme as it is (theme-swatches.test.ts), so picking two suggestions never
// ends in an adjusted colour.

export const PAPER_SWATCHES: Record<ColorScheme, readonly string[]> = {
  light: ['#ffffff', '#faf5ec', '#f4f8ea', '#fff6f7', '#f9f6ff', '#f2f5f9'],
  dark: ['#1c1d1b', '#1a2119', '#251a1f', '#1c1a27', '#152028', '#231d19'],
}

export const ACCENT_SWATCHES: Record<ColorScheme, readonly string[]> = {
  light: ['#426e2f', '#b33552', '#6c56ab', '#2f5f9e', '#a34829', '#1b6e66', '#7b5237', '#8a3a6b'],
  dark: ['#a9cf8e', '#f4a9c2', '#bcaaf2', '#9cc3f0', '#f0a585', '#7fd0c4', '#d9b48f', '#e3a3cf'],
}

export interface FacePairing {
  id: 'app' | 'cozy' | 'sweet' | 'notebook' | 'elegant' | 'editorial'
  /** Null: the app's own (Jost for the interface; the device's note faces for titles and text). */
  interface: FaceId | null
  titles: FaceId | null
  text: FaceId | null
}

export const FACE_PAIRINGS: readonly FacePairing[] = [
  { id: 'app', interface: null, titles: null, text: null },
  { id: 'cozy', interface: 'nunito', titles: 'fredoka', text: 'nunito' },
  { id: 'sweet', interface: 'quicksand', titles: 'comfortaa', text: 'quicksand' },
  { id: 'notebook', interface: 'nunito', titles: 'caveat', text: 'newsreader' },
  { id: 'elegant', interface: null, titles: 'cormorant', text: 'eb-garamond' },
  { id: 'editorial', interface: null, titles: 'playfair', text: 'newsreader' },
]

/**
 * The swatch of the other scheme in the same place (a green stays green when the theme turns
 * dark); a colour that is not a swatch becomes the first.
 */
export function swatchAcross(
  swatches: Record<ColorScheme, readonly string[]>,
  from: ColorScheme,
  value: string,
): string {
  const to: ColorScheme = from === 'light' ? 'dark' : 'light'
  const index = Math.max(0, swatches[from].indexOf(value))
  return swatches[to][index] ?? swatches[to][0] ?? value
}
