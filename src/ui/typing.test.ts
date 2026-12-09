import { describe, expect, it } from 'vitest'
import { isTypingTarget } from './typing'

/** Enough of an element for isTypingTarget: its tag, its attributes, its editable ancestor. */
function element(
  tag: string,
  attributes: Record<string, string> = {},
  insideEditable = false,
): Element {
  return {
    tagName: tag.toUpperCase(),
    getAttribute: (name: string) => attributes[name] ?? null,
    closest: () => (insideEditable ? ({} as Element) : null),
  } as unknown as Element
}

describe('typing', () => {
  it('is in text fields, text areas, lists to choose from and editors', () => {
    expect(isTypingTarget(element('input'))).toBe(true)
    expect(isTypingTarget(element('input', { type: 'search' }))).toBe(true)
    expect(isTypingTarget(element('textarea'))).toBe(true)
    expect(isTypingTarget(element('select'))).toBe(true)
    expect(isTypingTarget(element('div', { contenteditable: 'true' }))).toBe(true)
    expect(isTypingTarget(element('p', {}, true))).toBe(true)
  })

  it('is not on buttons, check boxes, headings or nothing', () => {
    expect(isTypingTarget(element('input', { type: 'checkbox' }))).toBe(false)
    expect(isTypingTarget(element('button'))).toBe(false)
    expect(isTypingTarget(element('h1'))).toBe(false)
    expect(isTypingTarget(element('div', { contenteditable: 'false' }))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
