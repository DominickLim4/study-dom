import type * as Palette from '@/ui/palette'
import { faceFor } from '@/ui/faces'
import type { CustomTheme } from '@/vault'
import { customThemeKey, type CustomThemeEntry } from './theme'

// Created themes, from what the vault stores (a scheme, a paper, an accent, fonts) to what the
// page shows: the whole palette derived (src/ui/palette.ts) into a stylesheet. The palette's maths
// is loaded apart, only when there is a created theme to derive, so it never weighs on the first
// load; a device that opens in a created theme paints it from the entry it kept (theme.ts).

export type PaletteModule = typeof Palette

let palettePromise: Promise<PaletteModule> | null = null

export function loadPalette(): Promise<PaletteModule> {
  palettePromise ??= import('@/ui/palette').catch((error: unknown) => {
    palettePromise = null
    throw error
  })
  return palettePromise
}

/**
 * A created theme ready to show, or null when its key cannot be one (an id this version cannot put
 * in a selector). The colours are derived again from what was saved, so a theme saved by an older
 * version (or written by hand in the file) still reaches AA; hand-set tokens are kept only when
 * they do too. A font this version does not know, or not for that role, is the app's own.
 */
export function entryOf(palette: PaletteModule, theme: CustomTheme): CustomThemeEntry | null {
  const key = customThemeKey(theme.id)
  const derived = palette.withOverrides(
    palette.deriveTheme({ scheme: theme.scheme, paper: theme.paper, accent: theme.accent }),
    theme.overrides,
  )
  let css: string
  try {
    css = palette.themeCss(key, derived)
  } catch {
    return null
  }
  return {
    key,
    id: theme.id,
    name: theme.name,
    scheme: theme.scheme,
    frame: derived.tokens['frame'] ?? derived.paper,
    css,
    fonts: {
      interface: faceFor('interface', theme.fonts.interface),
      titles: faceFor('title', theme.fonts.titles),
      text: faceFor('text', theme.fonts.text),
    },
  }
}
