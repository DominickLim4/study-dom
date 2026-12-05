// Tela enxuta as plain data. Turning it on remembers the parts of the layout it changes and what it
// set them to; turning it off puts back each part the person left as the mode set it, and keeps
// each part they changed themselves while it was on (T1).

export interface LeanLayout {
  sidebarCollapsed: boolean
  /** Null while the notes area has not loaded: its panel is left alone until it does. */
  backlinksOpen: boolean | null
  /** The maximized pane's id, or null. */
  maximized: string | null
  /** The menu bar row (only in the menu bar navigation; always true otherwise). */
  menuBarShown: boolean
  /**
   * The topics beside a course's text folded away; null while the device has not said (and in a
   * memory written before the course screen had them): left alone then.
   */
  topicsCollapsed: boolean | null
}

export interface LeanMemory {
  /** As it was before the mode changed it. */
  before: LeanLayout
  /** As the mode set it. */
  applied: LeanLayout
}

export interface LeanContext {
  /** The focused pane's id. */
  focused: string
  /** How many panes are open; one pane is never maximized. */
  panes: number
}

/** What the mode turns the layout into. */
export function leanTarget(current: LeanLayout, context: LeanContext): LeanLayout {
  return {
    sidebarCollapsed: true,
    backlinksOpen: current.backlinksOpen === null ? null : false,
    maximized: context.panes > 1 ? context.focused : current.maximized,
    menuBarShown: false,
    topicsCollapsed: current.topicsCollapsed === null ? null : true,
  }
}

/** Turning the mode on: what to apply, and what to remember for turning it off. */
export function enterLean(current: LeanLayout, context: LeanContext): LeanMemory {
  return { before: current, applied: leanTarget(current, context) }
}

/**
 * A part that loaded while the mode was on (the notes area's backlinks): remembered as it was
 * and set as the mode wants it. Parts known already are left as they are.
 */
export function adoptBacklinks(memory: LeanMemory, open: boolean): LeanMemory {
  if (memory.before.backlinksOpen !== null) return memory
  return {
    before: { ...memory.before, backlinksOpen: open },
    applied: { ...memory.applied, backlinksOpen: false },
  }
}

function restored<T>(before: T, applied: T, current: T): T {
  // Still as the mode set it: the person did not change it, so it goes back.
  return Object.is(current, applied) ? before : current
}

/**
 * Turning the mode off: each part back as it was, unless the person changed that part while the
 * mode was on. A maximized pane that no longer exists, or is no longer the focused one, is not
 * brought back.
 */
export function leaveLean(
  memory: LeanMemory,
  current: LeanLayout,
  context: { focused: string; paneIds: readonly string[] },
): LeanLayout {
  const { before, applied } = memory
  let maximized = restored(before.maximized, applied.maximized, current.maximized)
  if (
    maximized !== null &&
    (!context.paneIds.includes(maximized) || maximized !== context.focused)
  ) {
    maximized = null
  }
  return {
    sidebarCollapsed: restored(
      before.sidebarCollapsed,
      applied.sidebarCollapsed,
      current.sidebarCollapsed,
    ),
    // Not loaded now, or never seen while the mode was on: left as it is.
    backlinksOpen:
      current.backlinksOpen === null || before.backlinksOpen === null
        ? current.backlinksOpen
        : restored(before.backlinksOpen, applied.backlinksOpen, current.backlinksOpen),
    maximized,
    menuBarShown: restored(before.menuBarShown, applied.menuBarShown, current.menuBarShown),
    topicsCollapsed:
      current.topicsCollapsed === null ||
      before.topicsCollapsed === null ||
      applied.topicsCollapsed === null
        ? current.topicsCollapsed
        : restored(before.topicsCollapsed, applied.topicsCollapsed, current.topicsCollapsed),
  }
}

function isLayout(value: unknown): value is LeanLayout {
  if (typeof value !== 'object' || value === null) return false
  const layout = value as Record<string, unknown>
  return (
    typeof layout['sidebarCollapsed'] === 'boolean' &&
    (layout['backlinksOpen'] === null || typeof layout['backlinksOpen'] === 'boolean') &&
    (layout['maximized'] === null || typeof layout['maximized'] === 'string') &&
    typeof layout['menuBarShown'] === 'boolean' &&
    // Absent in a memory written before the course screen had its topics.
    (layout['topicsCollapsed'] === undefined ||
      layout['topicsCollapsed'] === null ||
      typeof layout['topicsCollapsed'] === 'boolean')
  )
}

/** A memory read back from the device, or null when it is not one. */
export function parseLeanMemory(value: unknown): LeanMemory | null {
  if (typeof value !== 'object' || value === null) return null
  const memory = value as Record<string, unknown>
  const { before, applied } = memory
  if (!isLayout(before) || !isLayout(applied)) return null
  return {
    before: {
      sidebarCollapsed: before.sidebarCollapsed,
      backlinksOpen: before.backlinksOpen,
      maximized: before.maximized,
      menuBarShown: before.menuBarShown,
      topicsCollapsed: before.topicsCollapsed ?? null,
    },
    applied: {
      sidebarCollapsed: applied.sidebarCollapsed,
      backlinksOpen: applied.backlinksOpen,
      maximized: applied.maximized,
      menuBarShown: applied.menuBarShown,
      topicsCollapsed: applied.topicsCollapsed ?? null,
    },
  }
}
