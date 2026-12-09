/**
 * The site's colour fields, taken from the app's own themes (themes.ts, copied from the app's
 * src/ui/tokens.css). A tint is a pair: a light theme for a light system setting and a dark one for
 * a dark setting, so a tile painted "rosa" is Aurora in light and Sakura noturna in dark.
 *
 * Each tint defines six custom properties, used by tiles, plates and coloured sections:
 *   --tint-bg       a whole section's field (the theme's frame; in dark, its surface)
 *   --tint-deep     a tile or a picture's plate, one step deeper (the theme's active fill)
 *   --tint-ink      text on either
 *   --tint-muted    secondary text on either (AA on both, checked by tools/check-contrast.mjs)
 *   --tint-accent   the theme's accent
 *   --tint-on-accent
 *
 * `grafite` is the inverse field: dark (Grafite) on a light page, light (Papel) on a dark page,
 * like the footer. `marca` is the brand's own teal tint (the app's selection colours).
 */
import { themes, type Theme } from '@/data/themes'

export type Tint = 'papel' | 'rosa' | 'gelo' | 'cha' | 'lilas' | 'grafite' | 'marca'

interface Values {
  bg: string
  deep: string
  ink: string
  muted: string
  accent: string
  onAccent: string
}

function theme(id: string): Theme {
  const found = themes.find((t) => t.id === id)
  if (!found) throw new Error(`Tema desconhecido: ${id}`)
  return found
}

/** A light theme as a field: its frame, one step deeper its active fill. */
function lightField(id: string): Values {
  const t = theme(id)
  return { bg: t.frame, deep: t.active, ink: t.text, muted: t.muted, accent: t.accent, onAccent: t.onAccent }
}

/** A dark theme as a field on the dark page: its surface, one step lighter its active fill. */
function darkField(id: string): Values {
  const t = theme(id)
  return { bg: t.surface, deep: t.active, ink: t.text, muted: t.muted, accent: t.accent, onAccent: t.onAccent }
}

const papel = theme('light')
const grafite = theme('dark')

export const tints: Record<Tint, { light: Values; dark: Values }> = {
  papel: { light: lightField('light'), dark: darkField('dark') },
  rosa: { light: lightField('aurora'), dark: darkField('sakura-noturna') },
  gelo: { light: lightField('geada'), dark: darkField('madrugada') },
  cha: { light: lightField('matcha'), dark: darkField('matcha-noturno') },
  lilas: { light: lightField('lavanda'), dark: darkField('lavanda-noturna') },
  grafite: {
    light: {
      bg: grafite.sheet,
      deep: grafite.active,
      ink: grafite.text,
      muted: grafite.muted,
      accent: grafite.accent,
      onAccent: grafite.onAccent,
    },
    dark: {
      bg: papel.frame,
      deep: papel.active,
      ink: papel.text,
      muted: papel.muted,
      accent: papel.accent,
      onAccent: papel.onAccent,
    },
  },
  // The app's teal tints: --code-bracket #e3ece9 and --selection #cfe6e2 in Papel, --selection
  // #2d4a46 in Grafite. Grafite's muted grey is too faint on #2d4a46, so text there stays in ink.
  marca: {
    light: { bg: '#e3ece9', deep: '#cfe6e2', ink: papel.text, muted: papel.muted, accent: papel.accent, onAccent: papel.onAccent },
    dark: { bg: grafite.surface, deep: '#2d4a46', ink: grafite.text, muted: grafite.text, accent: grafite.accent, onAccent: grafite.onAccent },
  },
}

function declarations(v: Values): string {
  return `--tint-bg:${v.bg};--tint-deep:${v.deep};--tint-ink:${v.ink};--tint-muted:${v.muted};--tint-accent:${v.accent};--tint-on-accent:${v.onAccent}`
}

/** The CSS for every tint, light first and dark under the system's dark setting. */
export const tintCss = (() => {
  const names = Object.keys(tints) as Tint[]
  // Papel is also the default, so a plate outside any tinted scope still has a field.
  const selector = (n: Tint) => (n === 'papel' ? ':root,.tint-papel' : `.tint-${n}`)
  const light = names.map((n) => `${selector(n)}{${declarations(tints[n].light)}}`).join('')
  const dark = names.map((n) => `${selector(n)}{${declarations(tints[n].dark)}}`).join('')
  return `${light}@media (prefers-color-scheme:dark){${dark}}`
})()
