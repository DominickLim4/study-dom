// The theme's seven named hues (`--red` … `--purple` in src/ui/tokens.css). Every theme, the six
// that come with the app and the ones a person creates, defines each of them so that it reads as
// text on the sheet and on panels. Anything the person colours in the vault (a flashcard pack, a
// folder) names one of these, never a colour code: the colour then follows the theme and keeps its
// contrast.

export const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const
export type Hue = (typeof HUES)[number]

export function isHue(value: unknown): value is Hue {
  return typeof value === 'string' && (HUES as readonly string[]).includes(value)
}

/** The hues a name can be given: every one but red, which says only that something failed. */
const NAME_HUES: readonly Hue[] = HUES.filter((hue) => hue !== 'red')

/**
 * A hue of its own for something that has no colour written anywhere (a course, by its folder):
 * the same name always gets the same hue, and names spread over the palette. Nothing is stored;
 * the hue follows the theme like any other.
 */
export function hueFor(name: string): Hue {
  // FNV-1a over the UTF-16 code units, then a mix: small, stable, well spread for short names.
  let hash = 0x811c9dc5
  for (let at = 0; at < name.length; at++) {
    hash = Math.imul(hash ^ name.charCodeAt(at), 0x01000193)
  }
  // A final mix, so names that differ in one letter land apart.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  // Unsigned before the remainder: a negative one would pick no hue.
  hash = (hash ^ (hash >>> 16)) >>> 0
  return NAME_HUES[hash % NAME_HUES.length] ?? 'blue'
}
