/** The element that last had the keyboard focus in each pane, to give it back. */
export const lastFocus = new WeakMap<HTMLElement, HTMLElement>()

/** Puts the keyboard in a pane: where it was last, else its title, else the pane itself. */
export function focusInto(id: string): void {
  requestAnimationFrame(() => {
    const pane = document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(id)}"]`)
    if (pane === null || pane.contains(document.activeElement)) return
    const last = lastFocus.get(pane)
    const target =
      last !== undefined && last.isConnected && pane.contains(last)
        ? last
        : pane.querySelector<HTMLElement>('h1[tabindex]')
    ;(target ?? pane).focus({ preventScroll: true })
  })
}
