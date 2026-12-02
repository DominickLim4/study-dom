import { z } from 'zod'
import { isVaultFsError, type Stat, type VaultFS } from '@/platform/types'
import { joinPath } from './paths'
import { REVIEW_SETTINGS } from './review-format'
import { META_DIR } from './vault'

// The vault's shared settings, `.studydom/settings.json`: what follows the vault to every device
// (device preferences stay on the device). Only the review settings are read today; any other key
// in the file is kept as it is when the file is written.

export const SETTINGS_PATH = joinPath(META_DIR, 'settings.json')
/** A settings file far larger than this is not worth parsing. */
const MAX_SETTINGS_BYTES = 256 * 1024
/** Writes tried in a row when another device or tab keeps changing the file meanwhile. */
const MAX_ATTEMPTS = 5

export const REVIEW_LIMITS = {
  newPerDay: { min: 0, max: 200 },
  desiredRetention: { min: 0.7, max: 0.97 },
} as const

export interface ReviewSettings {
  /** New cards a day, across devices. */
  newPerDay: number
  /** The recall probability the scheduler aims at. */
  desiredRetention: number
}

export const DEFAULT_REVIEW_SETTINGS: ReviewSettings = {
  newPerDay: REVIEW_SETTINGS.newPerDay,
  desiredRetention: REVIEW_SETTINGS.desiredRetention,
}

const newPerDaySchema = z
  .number()
  .int()
  .min(REVIEW_LIMITS.newPerDay.min)
  .max(REVIEW_LIMITS.newPerDay.max)
const retentionSchema = z
  .number()
  .min(REVIEW_LIMITS.desiredRetention.min)
  .max(REVIEW_LIMITS.desiredRetention.max)
const objectSchema = z.record(z.string(), z.unknown())

type JsonObject = Record<string, unknown>

/** The file's top-level object; an absent, unreadable or non-object file reads as empty. */
function objectOf(text: string | null): JsonObject {
  if (text === null || text.length > MAX_SETTINGS_BYTES) return {}
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return {}
  }
  const parsed = objectSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}

/** Each field on its own: a missing or invalid one takes its default, the others still count. */
export function reviewSettingsOf(file: JsonObject): ReviewSettings {
  const review = objectSchema.safeParse(file['review'])
  const fields = review.success ? review.data : {}
  const newPerDay = newPerDaySchema.safeParse(fields['newPerDay'])
  const retention = retentionSchema.safeParse(fields['desiredRetention'])
  return {
    newPerDay: newPerDay.success ? newPerDay.data : DEFAULT_REVIEW_SETTINGS.newPerDay,
    desiredRetention: retention.success ? retention.data : DEFAULT_REVIEW_SETTINGS.desiredRetention,
  }
}

async function readFile(fs: VaultFS): Promise<{ text: string; stat: Stat } | null> {
  try {
    return await fs.readText(SETTINGS_PATH)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
}

/** The review settings of the vault; the defaults when the file is absent or a field invalid. */
export async function readReviewSettings(fs: VaultFS): Promise<ReviewSettings> {
  let read: { text: string } | null
  try {
    read = await readFile(fs)
  } catch {
    return { ...DEFAULT_REVIEW_SETTINGS }
  }
  return reviewSettingsOf(objectOf(read?.text ?? null))
}

/**
 * Changes some review settings and returns them as written. The file is written only over the
 * version just read (`ifUnchanged`); when another device or tab changed it meanwhile, it is read
 * again and the change applied to that version, so neither write is lost. Keys this app does not
 * know are kept. A value out of bounds is refused (RangeError) before anything is written.
 */
export async function writeReviewSettings(
  fs: VaultFS,
  patch: Partial<ReviewSettings>,
): Promise<ReviewSettings> {
  if (patch.newPerDay !== undefined && !newPerDaySchema.safeParse(patch.newPerDay).success) {
    throw new RangeError(`newPerDay out of bounds: ${String(patch.newPerDay)}`)
  }
  if (
    patch.desiredRetention !== undefined &&
    !retentionSchema.safeParse(patch.desiredRetention).success
  ) {
    throw new RangeError(`desiredRetention out of bounds: ${String(patch.desiredRetention)}`)
  }
  for (let attempt = 1; ; attempt++) {
    const read = await readFile(fs)
    const file = objectOf(read?.text ?? null)
    const review = objectSchema.safeParse(file['review'])
    const settings = { ...reviewSettingsOf(file), ...patch }
    const next: JsonObject = {
      ...file,
      review: { ...(review.success ? review.data : {}), ...settings },
    }
    try {
      await fs.write(SETTINGS_PATH, `${JSON.stringify(next, null, 2)}\n`, {
        ifUnchanged: read?.stat ?? null,
      })
      return settings
    } catch (error) {
      const conflict = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!conflict || attempt >= MAX_ATTEMPTS) throw error
    }
  }
}
