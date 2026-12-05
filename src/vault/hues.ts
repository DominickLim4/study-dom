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
