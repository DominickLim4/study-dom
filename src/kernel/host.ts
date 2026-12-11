import { createContext, createElement, useContext, type ComponentType, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
import type { ThemeId } from '@/ui/themes'
import type {
  LogEvent,
  RecordResult,
  newActivityEvent,
  newAttemptEvent,
  newLessonDoneEvent,
  newMarkChangeEvent,
  newMarkEvent,
  newReviewEvent,
  newRoadmapNodeEvent,
  newStudiedEvent,
} from '@/vault'
import type { Place } from './places'

// What a module's screen asks of the app without knowing it: the status line, the event log, the
// notice shown while offline, the device, the notes' Markdown reader, the theme shown, and the pane
// the screen is drawn in. The shell provides them (src/app/module-host.tsx and the panes'
// workspace); the module reaches them by these hooks.

export type AnnouncementTone = 'positive' | 'negative'

export interface AnnouncementExtras {
  /** One action offered with the message (Desfazer); it ends the announcement. */
  action?: { label: string; run: () => void }
  /** A list behind a "details" button, for results that need more than one line. */
  details?: { title: string; items: string[] }
  /**
   * Waits for the message on the line to end instead of replacing it: for news that is not the
   * result of what the person just did (a level up, a badge), so it never hides that result.
   */
  wait?: boolean
  /** The message of a break (a focus session ended): never held, and what was held follows it. */
  ending?: boolean
}

/** Says something on the app's status line. */
export type Announce = (
  message: string,
  tone: AnnouncementTone,
  extras?: AnnouncementExtras,
) => void

/** The log's event constructors, as `record` hands them to the module (loaded on demand). */
export interface EventLogApi {
  newActivityEvent: typeof newActivityEvent
  newAttemptEvent: typeof newAttemptEvent
  newLessonDoneEvent: typeof newLessonDoneEvent
  newMarkChangeEvent: typeof newMarkChangeEvent
  newMarkEvent: typeof newMarkEvent
  newReviewEvent: typeof newReviewEvent
  newRoadmapNodeEvent: typeof newRoadmapNodeEvent
  newStudiedEvent: typeof newStudiedEvent
}

/**
 * A Markdown document as the notes read it: nodes with a type, attributes, children, text and
 * marks (ProseMirror's JSON). Only its shape is promised here; the notes own what it holds.
 */
export interface MarkdownNode {
  type?: string | undefined
  attrs?: Record<string, unknown> | undefined
  content?: MarkdownNode[] | undefined
  text?: string | undefined
  marks?: { type: string; attrs?: Record<string, unknown> | undefined }[] | undefined
}

export interface ModuleHost {
  announce: Announce
  /**
   * Records the event `make` builds for this device's id. An event that cannot reach the vault
   * waits on the device ('queued') and is written when a vault opens again.
   */
  record(make: (log: EventLogApi, device: string) => LogEvent): Promise<RecordResult>
  /** The line that says a part of the app is not downloaded while offline; calls back when online. */
  OfflineHint: ComponentType<{ onOnline?: () => void }>
  /** What this device keeps outside the vault. A module uses keys of its own ('<id>-…'). */
  local: LocalStore
  /**
   * The notes' Markdown reader (a note's text to its document), loaded on demand: the first call
   * brings its code, the others reuse it. Rejects when the code cannot be loaded (offline).
   */
  markdown: () => Promise<(markdown: string) => MarkdownNode>
  /** The built-in theme shown now; with a theme the person created, the built-in of its scheme. */
  builtInTheme: () => ThemeId
}

/** The pane a screen is drawn in. */
export interface ModulePane {
  id: string
  /**
   * Whether a pane fits beside this one: the window's room for panes, not the panes open now. A
   * new value comes with a new pane object when the window changes.
   */
  room: boolean
  /** Whether this pane has the focus now; read when asked. */
  focused(): boolean
  /**
   * Shows the place in this pane (the address follows only when this pane has the focus);
   * `beside`: the panes' own "open beside", relative to the pane that has the focus. A new pane is
   * opened beside it; with the most panes open, the other pane used last shows the place instead.
   * A note that is a tab of another pane is shown there, and that pane takes the focus; a note
   * that is a tab of the focused pane moves to the new pane, and the focused pane shows the tab
   * now active there, or the recent notes. A drawing, or a module's place only one pane may show
   * (`single`), that a pane shows already is focused there. `replace` does not apply. `stay`, with
   * `beside`: once it is shown, this pane takes the focus back.
   */
  go(place: Place, options?: { replace?: boolean; beside?: boolean; stay?: boolean }): void
  /**
   * Where the place is at hand: the id of a pane that shows it now (this one included; open,
   * even when the window hides it); else, for a note this pane keeps as a tab, this pane's id;
   * null when neither.
   */
  shownIn(place: Place): string | null
  /** Gives the focus to another pane that shows the place; false when no other pane does. */
  focusOther(place: Place): boolean
}

const ModuleHostContext = createContext<ModuleHost | null>(null)
const ModulePaneContext = createContext<ModulePane | null>(null)

// Written without JSX: the kernel is plain TypeScript, read also by the build's own checks.
export function ModuleHostProvider({ host, children }: { host: ModuleHost; children: ReactNode }) {
  return createElement(ModuleHostContext, { value: host }, children)
}

export function ModulePaneProvider({ pane, children }: { pane: ModulePane; children: ReactNode }) {
  return createElement(ModulePaneContext, { value: pane }, children)
}

export function useModuleHost(): ModuleHost {
  const host = useContext(ModuleHostContext)
  if (host === null) throw new Error('useModuleHost needs the shell’s ModuleHostProvider above it')
  return host
}

export function usePane(): ModulePane {
  const pane = useContext(ModulePaneContext)
  if (pane === null) throw new Error('usePane needs a pane above it')
  return pane
}
