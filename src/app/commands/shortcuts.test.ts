import { describe, expect, it } from 'vitest'
import {
  findByShortcut,
  formatShortcut,
  isApplePlatform,
  matchesShortcut,
  parseShortcut,
  type ShortcutEvent,
} from './shortcuts'

function press(key: string, modifiers: Partial<ShortcutEvent> = {}): ShortcutEvent {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === ',' ? 'Comma' : key
  return {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  }
}

describe('parseShortcut', () => {
  it('reads modifiers and the key', () => {
    expect(parseShortcut('Mod+Shift+K')).toEqual({ mod: true, shift: true, alt: false, key: 'k' })
    expect(parseShortcut('Mod+,')).toEqual({ mod: true, shift: false, alt: false, key: ',' })
    expect(parseShortcut('Alt+Enter')).toEqual({
      mod: false,
      shift: false,
      alt: true,
      key: 'enter',
    })
  })

  it('refuses an unknown modifier or a missing key', () => {
    expect(() => parseShortcut('Hyper+K')).toThrow(/unknown modifier/)
    expect(() => parseShortcut('Mod+')).toThrow(/no key/)
  })
})

describe('isApplePlatform', () => {
  it('recognises macOS and iOS', () => {
    expect(isApplePlatform({ platform: 'MacIntel' })).toBe(true)
    expect(isApplePlatform({ userAgentData: { platform: 'macOS' } })).toBe(true)
    expect(isApplePlatform({ platform: 'iPhone' })).toBe(true)
    expect(isApplePlatform({ userAgentData: { platform: '' }, platform: 'MacIntel' })).toBe(true)
  })

  it('treats Windows, Linux and the unknown as Ctrl platforms', () => {
    expect(isApplePlatform({ platform: 'Win32' })).toBe(false)
    expect(isApplePlatform({ userAgentData: { platform: 'Linux' } })).toBe(false)
    expect(isApplePlatform(undefined)).toBe(false)
  })
})

describe('matchesShortcut', () => {
  it('is ⌘ on Apple platforms and Ctrl elsewhere', () => {
    expect(matchesShortcut(press('k', { metaKey: true }), 'Mod+K', true)).toBe(true)
    expect(matchesShortcut(press('k', { ctrlKey: true }), 'Mod+K', true)).toBe(false)
    expect(matchesShortcut(press('k', { ctrlKey: true }), 'Mod+K', false)).toBe(true)
    expect(matchesShortcut(press('k', { metaKey: true }), 'Mod+K', false)).toBe(false)
  })

  it('needs exactly the modifiers of the shortcut', () => {
    expect(matchesShortcut(press('k'), 'Mod+K', false)).toBe(false)
    expect(matchesShortcut(press('K', { ctrlKey: true, shiftKey: true }), 'Mod+K', false)).toBe(
      false,
    )
    expect(
      matchesShortcut(press('K', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+K', false),
    ).toBe(true)
    expect(matchesShortcut(press('k', { ctrlKey: true, altKey: true }), 'Mod+K', false)).toBe(false)
  })

  it('falls back to the physical key when the layout or Alt changes the character', () => {
    expect(
      matchesShortcut(
        { ...press('k', { altKey: true, metaKey: true }), key: '˚' },
        'Mod+Alt+K',
        true,
      ),
    ).toBe(true)
    expect(matchesShortcut({ ...press(',', { metaKey: true }), key: ';' }, 'Mod+,', true)).toBe(
      true,
    )
    expect(
      matchesShortcut(
        { ...press('1', { ctrlKey: true }), code: 'Digit1', key: '!' },
        'Mod+1',
        false,
      ),
    ).toBe(true)
  })

  it('does not confuse different keys', () => {
    expect(matchesShortcut(press('b', { ctrlKey: true }), 'Mod+K', false)).toBe(false)
    expect(matchesShortcut(press('Enter', { ctrlKey: true }), 'Mod+,', false)).toBe(false)
  })
})

describe('formatShortcut', () => {
  it('uses symbols on Apple platforms', () => {
    expect(formatShortcut('Mod+K', true)).toBe('⌘K')
    // Apple's order: ⌥ then ⇧ then ⌘.
    expect(formatShortcut('Mod+Shift+K', true)).toBe('⇧⌘K')
    expect(formatShortcut('Alt+Shift+D', true)).toBe('⌥⇧D')
    expect(formatShortcut('Mod+,', true)).toBe('⌘,')
    expect(formatShortcut('Alt+Enter', true)).toBe('⌥Enter')
  })

  it('uses names elsewhere', () => {
    expect(formatShortcut('Mod+K', false)).toBe('Ctrl+K')
    expect(formatShortcut('Mod+Shift+B', false)).toBe('Ctrl+Shift+B')
    expect(formatShortcut('Mod+,', false)).toBe('Ctrl+,')
    expect(formatShortcut('Alt+Shift+D', false)).toBe('Shift+Alt+D')
  })
})

describe('findByShortcut', () => {
  const commands = [
    { id: 'palette', shortcut: 'Mod+K' },
    { id: 'no-shortcut' },
    { id: 'sidebar', shortcut: 'Mod+B' },
  ]

  it('finds the command whose shortcut was pressed', () => {
    expect(findByShortcut(press('b', { ctrlKey: true }), commands, false)?.id).toBe('sidebar')
    expect(findByShortcut(press('k', { metaKey: true }), commands, true)?.id).toBe('palette')
  })

  it('finds nothing for other keys', () => {
    expect(findByShortcut(press('x', { ctrlKey: true }), commands, false)).toBeUndefined()
  })
})
