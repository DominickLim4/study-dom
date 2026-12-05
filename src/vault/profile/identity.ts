import type { VaultFS, VaultPath } from '@/platform/types'
import { DECK_LIMITS } from '@/vault/deck-format'
import {
  SettingsUnreadableError,
  readSettingsFile,
  sectionOf,
  updateSettingsFile,
  type JsonObject,
} from '@/vault/settings'
import { META_DIR } from '@/vault/vault'
import { ProfileInputError } from './errors'
import {
  isMetaImagePath,
  readMetaImage,
  removeMetaImage,
  writeMetaImage,
  type MetaImage,
  type MetaImageFile,
  type MetaImageProblem,
} from './meta-image'

export { ProfileInputError, isProfileInputError, type ProfileInputCode } from './errors'

// Who the profile is: a display name and a short bio in the vault's shared settings
// (`.studydom/settings.json`, key `profile`, so they follow the vault to every device), and an
// avatar image as `.studydom/avatar.<ext>`. The avatar follows the flashcard image rules: PNG,
// JPEG, WebP, GIF or SVG, by extension and by the file's first bytes, at most 8 MB; an SVG is only
// ever shown with an <img> element (its scripts never run), never put into the page.

export const PROFILE_LIMITS = {
  /** Characters of the display name, after trimming. */
  name: 60,
  /** Characters of the bio, after trimming. */
  bio: 280,
  /** Lines of the bio. */
  bioLines: 6,
  avatarBytes: DECK_LIMITS.maxMediaBytes,
  /** The banner follows the avatar's rules, its size limit included. */
  bannerBytes: DECK_LIMITS.maxMediaBytes,
} as const

export interface ProfileIdentity {
  /** '' when not set. */
  name: string
  /** '' when not set; may hold line breaks. */
  bio: string
}

/** The name as stored: one line, control characters and runs of spaces as one space, trimmed. */
export function cleanProfileName(value: string): string {
  return (
    value
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f\s]+/gu, ' ')
      .trim()
  )
}

/** The bio as stored: line breaks kept (blank lines folded), other control characters dropped. */
export function cleanProfileBio(value: string): string {
  return (
    value
      .normalize('NFC')
      .replace(/\r\n?/gu, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/gu, ' ')
      .split('\n')
      .map((line) => line.replace(/\s+/gu, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim()
  )
}

/** Length in characters (code points), so an emoji counts once, as a person counts it. */
function lengthOf(text: string): number {
  return Array.from(text).length
}

function validName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = cleanProfileName(value)
  return lengthOf(name) <= PROFILE_LIMITS.name ? name : null
}

function validBio(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const bio = cleanProfileBio(value)
  return lengthOf(bio) <= PROFILE_LIMITS.bio && bio.split('\n').length <= PROFILE_LIMITS.bioLines
    ? bio
    : null
}

/** The profile in a settings file: each field on its own; an invalid one reads as empty. */
export function profileOf(file: JsonObject): ProfileIdentity {
  const section = sectionOf(file, 'profile')
  return { name: validName(section['name']) ?? '', bio: validBio(section['bio']) ?? '' }
}

/** The vault's profile; empty when the file is absent or unreadable. Storage errors are passed on. */
export async function readProfile(fs: VaultFS): Promise<ProfileIdentity> {
  return profileOf((await readSettingsFile(fs)).file)
}

/**
 * Changes the name or the bio (cleaned as cleanProfileName and cleanProfileBio say) and returns
 * the profile as written. Over the limits: ProfileInputError, nothing written. The file is written
 * over the version just read (`ifUnchanged`), again over a newer one when another device or tab
 * changed it meanwhile; other keys of `profile` and of the file are kept. An unreadable settings
 * file is never written over: SettingsUnreadableError.
 */
export async function writeProfile(
  fs: VaultFS,
  patch: Partial<ProfileIdentity>,
): Promise<ProfileIdentity> {
  const change: Partial<ProfileIdentity> = {}
  if (patch.name !== undefined) {
    const name = validName(patch.name)
    if (name === null) {
      throw new ProfileInputError(
        'name',
        `the name has more than ${String(PROFILE_LIMITS.name)} characters`,
      )
    }
    change.name = name
  }
  if (patch.bio !== undefined) {
    const bio = validBio(patch.bio)
    if (bio === null) {
      throw new ProfileInputError(
        'bio',
        `the bio has more than ${String(PROFILE_LIMITS.bio)} characters or ${String(PROFILE_LIMITS.bioLines)} lines`,
      )
    }
    change.bio = bio
  }
  return updateSettingsFile(fs, (file, unreadable) => {
    // The file holds far more than the profile: never replaced by it.
    if (unreadable) throw new SettingsUnreadableError()
    const result = { ...profileOf(file), ...change }
    return { next: { ...file, profile: { ...sectionOf(file, 'profile'), ...change } }, result }
  })
}

// ---- avatar -----------------------------------------------------------------------------------

const AVATAR: MetaImage = { stem: 'avatar', maxBytes: PROFILE_LIMITS.avatarBytes }

/** True for a path the avatar may be stored at ('.studydom/avatar.png' and the like). */
export function isAvatarPath(path: VaultPath): boolean {
  return isMetaImagePath(AVATAR.stem, path)
}

export type AvatarFile = MetaImageFile

/**
 * Why the avatar cannot be shown: `too-large` (above PROFILE_LIMITS.avatarBytes) or `content`
 * (the first bytes are not those of the type its name says). The profile still works.
 */
export type AvatarProblem = MetaImageProblem

/**
 * The avatar, read and checked: null when there is none. When there are several (a copy made by
 * a sync), the newest is the avatar. Anything wrong with it is a problem, never an exception;
 * storage failures other than a missing file are passed on.
 */
export function readAvatar(
  fs: VaultFS,
): Promise<{ file: AvatarFile } | { problem: AvatarProblem } | null> {
  return readMetaImage(fs, AVATAR)
}

/**
 * Sets (or replaces) the avatar with `bytes`, whose type is told by `fileName`'s extension (the
 * rest of the name is not used). Refused with ProfileInputError, nothing written: not an allowed
 * image type (`type`), bytes that do not start as that type (`content`), empty or above
 * PROFILE_LIMITS.avatarBytes (`too-large`, `content`). The new file is written first, then any
 * avatar of another type removed. Returns its path.
 */
export function setAvatar(fs: VaultFS, bytes: Uint8Array, fileName: string): Promise<VaultPath> {
  return writeMetaImage(fs, AVATAR, bytes, fileName)
}

/** Removes the avatar (every avatar file); the profile then shows its monogram. */
export function removeAvatar(fs: VaultFS): Promise<void> {
  return removeMetaImage(fs, AVATAR.stem)
}

/** True when a change to `paths` (as the vault's watcher reports them) may change the avatar. */
export function affectsAvatar(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => path === '' || path === META_DIR || isAvatarPath(path))
}
