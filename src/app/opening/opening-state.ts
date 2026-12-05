import type { LocalStore } from '@/platform/types'
import { loadGuidesOn } from '@/app/guides/guides'

/**
 * The opening (the safe, its key and the areas coming out as clouds) plays once, after a vault is
 * created on this device: FirstRunScreen writes 'pending' under this key before the vault exists,
 * and the opening writes 'done' when it ends, whichever way it ends.
 */
export const OPENING_KEY = 'opening'

export type OpeningValue = 'pending' | 'done'

/** Whether the opening plays now: the device asked for it and the guides are on. */
export function shouldShowOpening(value: unknown, guidesOn: boolean): boolean {
  return guidesOn && value === 'pending'
}

/** Reads the device; a device that does not answer plays nothing. */
export async function loadOpening(local: LocalStore): Promise<boolean> {
  try {
    const [value, guidesOn] = await Promise.all([
      local.get<unknown>(OPENING_KEY),
      loadGuidesOn(local),
    ])
    return shouldShowOpening(value, guidesOn)
  } catch {
    return false
  }
}

/** The opening has ended: it never plays again on this device. */
export async function finishOpening(local: LocalStore): Promise<void> {
  await local.set(OPENING_KEY, 'done' satisfies OpeningValue).catch(() => undefined)
}
