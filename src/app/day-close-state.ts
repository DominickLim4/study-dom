import type { VaultFS, VaultPath } from '@/platform/types'
import { DailyAppendError, appendDayClose, dailyNotePath, type DayCloseFacts } from '@/vault'

// "Fechar o dia" › "Fechar o dia", without React: what an editor holds of today's daily note is
// saved first (the append is conditional on the file as it is), then the closing is appended (see
// appendDayClose). The draft of "Como foi?" lives on the device until the day is closed, under
// `day-close-draft:<vaultId>` = {v: 1, text}; it does not follow the date (text is never thrown
// away by the clock: what was written late at night is still there the next morning).

export function dayCloseDraftKey(vaultId: string): string {
  return `day-close-draft:${vaultId}`
}

/** The text of a kept draft; '' for none or anything else. */
export function parseDayCloseDraft(stored: unknown): string {
  if (typeof stored !== 'object' || stored === null) return ''
  const value = stored as { v?: unknown; text?: unknown }
  return value.v === 1 && typeof value.text === 'string' ? value.text : ''
}

export interface CloseDayDeps {
  fs: VaultFS
  /** Saves what an editor holds of `path`; false when text there stays unsaved. */
  flushPending: (path: VaultPath) => Promise<boolean>
  /**
   * When the day's numbers were read (the dialog's opening). The closing goes into the daily note
   * of that day, never of the moment it is confirmed: a dialog opened at 23:58 and confirmed past
   * midnight closes the day it shows, whose "Para amanhã" is the day after it.
   */
  at: Date
}

export type CloseDayResult =
  | { closed: true; daily: VaultPath }
  | { closed: false; reason: 'blocked-text' | 'blocked-daily' | 'unsaved' | 'error' }

export async function closeDay(
  deps: CloseDayDeps,
  facts: DayCloseFacts,
  text: string,
): Promise<CloseDayResult> {
  const daily = dailyNotePath(deps.at)
  try {
    if (!(await deps.flushPending(daily))) return { closed: false, reason: 'unsaved' }
    const written = await appendDayClose(deps.fs, facts, text, deps.at)
    return { closed: true, daily: written.path }
  } catch (error) {
    if (error instanceof DailyAppendError) {
      return { closed: false, reason: error.where === 'text' ? 'blocked-text' : 'blocked-daily' }
    }
    return { closed: false, reason: 'error' }
  }
}
