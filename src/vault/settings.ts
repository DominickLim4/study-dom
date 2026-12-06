import { z } from 'zod'
import { isVaultFsError, type Stat, type VaultFS } from '@/platform/types'
import { joinPath } from './paths'
import { REVIEW_SETTINGS } from './review-format'
import { META_DIR } from './vault'

// The vault's shared settings, `.studydom/settings.json`: what follows the vault to every device
// (device preferences stay on the device). The review settings live here, and the saved music list
// (see music.ts); any other key in the file is kept as it is when the file is written.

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

export type JsonObject = Record<string, unknown>

/** The file's top-level object; null when the text is not a JSON object or is far too large. */
function parseSettings(text: string): JsonObject | null {
  if (text.length > MAX_SETTINGS_BYTES) return null
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = objectSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** The file's top-level object; an absent, unreadable or non-object file reads as empty. */
function objectOf(text: string | null): JsonObject {
  return text === null ? {} : (parseSettings(text) ?? {})
}

/** A key of the file as an object; anything else (absent, a list, a number) reads as empty. */
export function sectionOf(file: JsonObject, key: string): JsonObject {
  const section = objectSchema.safeParse(file[key])
  return section.success ? section.data : {}
}

/** Each field on its own: a missing or invalid one takes its default, the others still count. */
export function reviewSettingsOf(file: JsonObject): ReviewSettings {
  const fields = sectionOf(file, 'review')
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

/**
 * The file as an object: empty and `absent` when there is no file; `unreadable` when it exists
 * but is not a JSON object (it is then read as empty). Storage errors are passed on.
 */
export async function readSettingsFile(
  fs: VaultFS,
): Promise<{ file: JsonObject; unreadable: boolean; absent: boolean }> {
  const read = await readFile(fs)
  if (read === null) return { file: {}, unreadable: false, absent: true }
  const file = parseSettings(read.text)
  return file === null
    ? { file: {}, unreadable: true, absent: false }
    : { file, unreadable: false, absent: false }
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
 * The settings file exists but is not a JSON object (a sync cut it short, a hand edit broke it), so
 * a change was refused: writing it would replace everything the file holds (created themes, the
 * notes tree, review and music settings) with the one change. Nothing was written.
 */
export class SettingsUnreadableError extends Error {
  constructor() {
    super(`${SETTINGS_PATH} is not a JSON object; it was not written over`)
    this.name = 'SettingsUnreadableError'
  }
}

export function isSettingsUnreadableError(error: unknown): error is SettingsUnreadableError {
  return error instanceof SettingsUnreadableError
}

/**
 * Rewrites the file from the version just read: `apply` gets that version (and whether it was
 * unreadable) and returns the whole next object and a result; `next: null` means nothing changes,
 * and nothing is written. The write is conditional on that version (`ifUnchanged`); when another
 * device or tab changed the file meanwhile, it is read again and `apply` runs on the new version,
 * so neither change is lost. Errors thrown by `apply` stop it. An unreadable file is never written
 * over (SettingsUnreadableError, unless `apply` threw its own error first) unless the caller asks
 * for it with `overwriteUnreadable`.
 */
export async function updateSettingsFile<T>(
  fs: VaultFS,
  apply: (file: JsonObject, unreadable: boolean) => { next: JsonObject | null; result: T },
  options: { overwriteUnreadable?: boolean } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const read = await readFile(fs)
    const parsed = read === null ? {} : parseSettings(read.text)
    const { next, result } = apply(parsed ?? {}, parsed === null)
    if (next === null) return result
    if (parsed === null && options.overwriteUnreadable !== true) {
      throw new SettingsUnreadableError()
    }
    try {
      await fs.write(SETTINGS_PATH, `${JSON.stringify(next, null, 2)}\n`, {
        ifUnchanged: read?.stat ?? null,
      })
      return result
    } catch (error) {
      const conflict = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!conflict || attempt >= MAX_ATTEMPTS) throw error
    }
  }
}

/**
 * Changes some review settings and returns them as written. The file is written only over the
 * version just read (`ifUnchanged`); when another device or tab changed it meanwhile, it is read
 * again and the change applied to that version, so neither write is lost. Keys this app does not
 * know are kept. A value out of bounds is refused (RangeError) before anything is written; an
 * unreadable file is never written over (SettingsUnreadableError).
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
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new SettingsUnreadableError()
    const settings = { ...reviewSettingsOf(file), ...patch }
    return {
      next: { ...file, review: { ...sectionOf(file, 'review'), ...settings } },
      result: settings,
    }
  })
}
