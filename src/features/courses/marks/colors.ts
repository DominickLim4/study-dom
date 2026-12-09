import { parseHex, rgbToHex } from '@/ui/color'
import type { MarkColor } from '@/vault'

// The highlighter's colours on the page. Each is the theme's own hue mixed into the reading sheet
// (marks.css: color-mix in srgb), so every theme, custom ones included, gets its own five; the
// text on a mark is always the theme's text colour, which is what has to stay readable.

/** The theme token each colour takes its hue from. */
export const MARK_HUE: Record<MarkColor, string> = {
  yellow: 'yellow',
  green: 'green',
  blue: 'blue',
  pink: 'red',
  purple: 'purple',
}

/** How much of the hue goes into the sheet (marks.css's --mark-mix), by the theme's scheme. */
export const MARK_MIX = { light: 0.28, dark: 0.3 } as const

/** What color-mix(in srgb, hue p, sheet) draws, for checking it (marks.css does the drawing). */
export function markGround(hue: string, sheet: string, share: number): string {
  const a = parseHex(hue)
  const b = parseHex(sheet)
  if (a === null || b === null) throw new Error(`not a #rrggbb colour: ${hue} / ${sheet}`)
  const mix = (x: number, y: number) => x * share + y * (1 - share)
  return rgbToHex({ r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b) })
}
