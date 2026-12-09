/**
 * Whether a click asks for its target beside the current one (Ctrl, ⌘ or Shift held): the links
 * of the lists open in this pane, or beside it with a modifier.
 */
export function withModifier(event: {
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
}): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}
