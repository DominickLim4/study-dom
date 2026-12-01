export interface Shortcut {
  mod: boolean
  shift: boolean
  alt: boolean
  /** Lower case: 'k', ',', 'enter'. */
  key: string
}

export type ShortcutEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

/** 'Mod+Shift+K' → { mod, shift, key: 'k' }. Throws on a shortcut with no key. */
export function parseShortcut(text: string): Shortcut {
  const parts = text.split('+').map((part) => part.trim())
  const key = parts.pop()?.toLowerCase() ?? ''
  if (key === '') throw new Error(`shortcut "${text}" has no key`)
  const modifiers = new Set(parts.map((part) => part.toLowerCase()))
  for (const modifier of modifiers) {
    if (modifier !== 'mod' && modifier !== 'shift' && modifier !== 'alt') {
      throw new Error(`shortcut "${text}" has an unknown modifier "${modifier}"`)
    }
  }
  return {
    mod: modifiers.has('mod'),
    shift: modifiers.has('shift'),
    alt: modifiers.has('alt'),
    key,
  }
}

interface NavigatorLike {
  platform?: string
  userAgent?: string
  userAgentData?: { platform?: string }
}

/** macOS, iOS and iPadOS use ⌘ where other systems use Ctrl. */
export function isApplePlatform(nav: NavigatorLike | undefined): boolean {
  // Any of these may be missing or empty depending on the browser; the first non-empty one wins.
  const platform =
    [nav?.userAgentData?.platform, nav?.platform, nav?.userAgent].find(
      (value) => value !== undefined && value !== '',
    ) ?? ''
  return /mac|iphone|ipad|ipod/i.test(platform)
}

const codeKeys: Record<string, string> = { ',': 'Comma', '.': 'Period', '/': 'Slash' }

function keyMatches(event: ShortcutEvent, key: string): boolean {
  if (event.key.toLowerCase() === key) return true
  // Layouts and Alt can change event.key; the physical key still identifies letters and digits.
  if (/^[a-z]$/.test(key)) return event.code === `Key${key.toUpperCase()}`
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}`
  const code = codeKeys[key]
  return code !== undefined && event.code === code
}

export function matchesShortcut(event: ShortcutEvent, text: string, apple: boolean): boolean {
  const shortcut = parseShortcut(text)
  const mod = apple ? event.metaKey : event.ctrlKey
  const other = apple ? event.ctrlKey : event.metaKey
  return (
    mod === shortcut.mod &&
    !other &&
    event.shiftKey === shortcut.shift &&
    event.altKey === shortcut.alt &&
    keyMatches(event, shortcut.key)
  )
}

const appleSymbols = { mod: '⌘', shift: '⇧', alt: '⌥' } as const
const otherNames = { mod: 'Ctrl', shift: 'Shift', alt: 'Alt' } as const

function keyLabel(key: string): string {
  if (key.length === 1) return key.toUpperCase()
  return key.charAt(0).toUpperCase() + key.slice(1)
}

/** '⇧⌘K' on Apple platforms (in Apple's ⌥⇧⌘ order), 'Ctrl+Shift+K' elsewhere. */
export function formatShortcut(text: string, apple: boolean): string {
  const shortcut = parseShortcut(text)
  if (apple) {
    const symbols = (['alt', 'shift', 'mod'] as const).filter((modifier) => shortcut[modifier])
    return symbols.map((modifier) => appleSymbols[modifier]).join('') + keyLabel(shortcut.key)
  }
  const order = (['mod', 'shift', 'alt'] as const).filter((modifier) => shortcut[modifier])
  return [...order.map((modifier) => otherNames[modifier]), keyLabel(shortcut.key)].join('+')
}

/** The first command whose shortcut the event presses. */
export function findByShortcut<T extends { shortcut?: string }>(
  event: ShortcutEvent,
  commands: readonly T[],
  apple: boolean,
): T | undefined {
  return commands.find(
    (command) => command.shortcut !== undefined && matchesShortcut(event, command.shortcut, apple),
  )
}
