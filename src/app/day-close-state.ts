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
  now?: () => Date
}

export type CloseDayResult =
  | { closed: true; daily: VaultPath }
  | { closed: false; reason: 'blocked-text' | 'blocked-daily' | 'unsaved' | 'error' }

export async function closeDay(
  deps: CloseDayDeps,
  facts: DayCloseFacts,
  text: string,
): Promise<CloseDayResult> {
  const now = (deps.now ?? (() => new Date()))()
  const daily = dailyNotePath(now)
  try {
    if (!(await deps.flushPending(daily))) return { closed: false, reason: 'unsaved' }
    const written = await appendDayClose(deps.fs, facts, text, now)
    return { closed: true, daily: written.path }
  } catch (error) {
    if (error instanceof DailyAppendError) {
      return { closed: false, reason: error.where === 'text' ? 'blocked-text' : 'blocked-daily' }
    }
    return { closed: false, reason: 'error' }
  }
}
