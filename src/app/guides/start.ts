// When an area's guide starts by itself: guides are on, the opening is not on screen, the area has
// not been seen on this device, no guide is already running, and the screen is free (no other
// dialog or menu over it, no one typing). The facts are gathered by the guides' host; the rule is
// here, on its own, so each condition is a test.

export interface StartFacts {
  /** The device's switch; null until it has been read. */
  guidesOn: boolean | null
  /** The opening (after a vault is created) is on screen. */
  openingShown: boolean
  /** The areas seen on this device; null until read. */
  seen: readonly string[] | null
  /** The area whose main screen is shown; null on a screen that does not start a guide. */
  area: string | null
  /** A guide is on screen already. */
  running: boolean
}

/** Whether the area's guide may start now, as far as the app's state goes. */
export function mayStart(facts: StartFacts): boolean {
  return (
    facts.guidesOn === true &&
    !facts.openingShown &&
    !facts.running &&
    facts.area !== null &&
    facts.seen !== null &&
    !facts.seen.includes(facts.area)
  )
}

/** What the screen is doing at the moment a guide would start. */
export interface ScreenFacts {
  /** Another dialog, menu or popover is open. */
  overlay: boolean
  /** The keyboard is in a field, an editor or anything else one types into. */
  typing: boolean
}

/** A guide never starts over another dialog or in the middle of typing; it waits. */
export function screenFree(screen: ScreenFacts): boolean {
  return !screen.overlay && !screen.typing
}

/** Whether `element` is something one types into: a text field, a text area, an editor. */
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

/**
 * What counts as another dialog or menu over the screen. The guide's own balloon is a dialog too
 * and is left out by its class.
 */
export const OVERLAY_SELECTOR = [
  '[role="dialog"]:not(.tour-balloon)',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"][data-state="open"]',
  'dialog[open]',
  '[data-radix-popper-content-wrapper]',
].join(', ')

/** The screen's facts, read from the document. */
export function readScreen(doc: Document): ScreenFacts {
  return {
    overlay: doc.querySelector(OVERLAY_SELECTOR) !== null,
    typing: isTypingTarget(doc.activeElement),
  }
}
