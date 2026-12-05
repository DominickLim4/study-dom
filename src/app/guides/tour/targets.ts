import type { TourStep } from '@/app/guides/tours'

// The parts of the screen a guide points at are marked with data-tour="<name>". The same name can
// mark more than one element (the navigation is the sidebar, the menu bar or the phone's menu
// button, whichever is on screen): the first one on screen is the one.

/** Shown: laid out with a size, not hidden by a style, not inside an inert part of the window. */
export function isShown(element: HTMLElement): boolean {
  if (element.closest('[inert]') !== null) return false
  const rect = element.getBoundingClientRect()
  if (rect.width < 1 || rect.height < 1) return false
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ visibilityProperty: true })
  }
  return true
}

/** The element a step points at: the first one marked with its name that is on screen. */
export function findTarget(name: string, doc: Document = document): HTMLElement | null {
  const found = doc.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(name)}"]`)
  for (const element of found) if (isShown(element)) return element
  return null
}

/** The steps a guide shows now: an optional step whose part is not on screen is left out. */
export function stepsShown(steps: readonly TourStep[], doc: Document = document): TourStep[] {
  return steps.filter(
    (step) =>
      step.optional !== true || step.target === null || findTarget(step.target, doc) !== null,
  )
}

/** The first part a guide must find before it starts: the screen has drawn it by then. */
export function firstTarget(steps: readonly TourStep[]): string | null {
  return steps.find((step) => step.target !== null && step.optional !== true)?.target ?? null
}
