import { createContext, createElement, useContext, type ComponentType, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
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
// notice shown while offline, and the pane the screen is drawn in. The shell provides them
// (src/app/module-host.tsx and the panes' workspace); the module reaches them by these hooks.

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
}

/** The pane a screen is drawn in. */
export interface ModulePane {
  id: string
  /**
   * Shows the place in this pane (the address follows only when this pane has the focus);
   * `beside`: in the pane beside this one, which is opened when there is none, and this pane stays
   * as it is (`replace` does not apply then).
   */
  go(place: Place, options?: { replace?: boolean; beside?: boolean }): void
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
