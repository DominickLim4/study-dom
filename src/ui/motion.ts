// The one answer to "should this move?". The app writes it on <html> before the first render
// (data-motion: the device's choice in Leitura e visão, or the system's prefers-reduced-motion
// when it follows the system), and every stylesheet and script reads it from there. Where nothing
// wrote it (a component on its own in a test), the system's setting decides.

const SYSTEM_REDUCED = '(prefers-reduced-motion: reduce)'

function root(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.documentElement
}

/** True when motion is reduced: what moves keeps its change of state and loses the travel. */
export function reducedMotion(): boolean {
  const chosen = root()?.dataset['motion']
  if (chosen === 'reduce') return true
  if (chosen === 'full') return false
  return typeof matchMedia === 'function' && matchMedia(SYSTEM_REDUCED).matches
}

/**
 * True when decorative motion may play (a pack leaning toward the pointer, entrances): not under
 * reduced motion, and not with celebrations and decorations turned off on this device.
 */
export function decorativeMotion(): boolean {
  return !reducedMotion() && root()?.dataset['celebrations'] !== 'off'
}
