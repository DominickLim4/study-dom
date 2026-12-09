/**
 * Whether `element` is something one types into: a text field (an `<input>` with no type is one),
 * a text area, a list to choose from, an editor. Keys pressed there belong to it, never to a
 * screen's own shortcuts.
 */
export function isTypingTarget(element: Element | null): boolean {
  if (element === null) return false
  const tag = element.tagName.toLowerCase()
  if (tag === 'textarea' || tag === 'select') return true
  if (tag === 'input') {
    const type = (element.getAttribute('type') ?? 'text').toLowerCase()
    return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'color', 'file'].includes(
      type,
    )
  }
  const editable = element.getAttribute('contenteditable')
  if (editable !== null && editable !== 'false') return true
  return element.closest('[contenteditable]:not([contenteditable="false"])') !== null
}
