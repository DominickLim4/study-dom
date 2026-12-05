import type { VaultFS, VaultPath } from '@/platform/types'
import {
  SETTINGS_PATH,
  SettingsUnreadableError,
  readSettingsFile,
  sectionOf,
  updateSettingsFile,
  type JsonObject,
} from '@/vault/settings'
import { META_DIR } from '@/vault/vault'
import { ProfileInputError } from './errors'
import { PROFILE_LIMITS } from './identity'
import {
  checkMetaImage,
  isMetaImagePath,
  readMetaImage,
  removeMetaImage,
  writeMetaImage,
  type MetaImage,
  type MetaImageFile,
  type MetaImageProblem,
} from './meta-image'

// The profile's banner: an image stored as `.studydom/banner.<ext>`, with exactly the avatar's
// rules (meta-image.ts: type by extension and by the first bytes, at most
// PROFILE_LIMITS.bannerBytes, SVG only ever as <img>), and the point of the image the screen keeps
// in view when it crops it, stored next to the rest of the profile in the vault's shared settings
// (`profile.bannerFocus: {"x": 0.5, "y": 0.3}`, each from 0 at the left/top to 1 at the
// right/bottom). Both follow the vault to every device. Without a banner the screen draws its own
// pattern in the theme's colours.

const BANNER: MetaImage = { stem: 'banner', maxBytes: PROFILE_LIMITS.bannerBytes }

export type BannerFile = MetaImageFile
/** Why the stored banner cannot be shown (see MetaImageProblem); the profile still works. */
export type BannerProblem = MetaImageProblem

export interface BannerFocus {
  /** 0: the left edge, 1: the right edge. */
  x: number
  /** 0: the top edge, 1: the bottom edge. */
  y: number
}

export const BANNER_CENTER: Readonly<BannerFocus> = Object.freeze({ x: 0.5, y: 0.5 })

const FOCUS_KEY = 'bannerFocus'

/** True for a path the banner may be stored at ('.studydom/banner.webp' and the like). */
export function isBannerPath(path: VaultPath): boolean {
  return isMetaImagePath(BANNER.stem, path)
}

/**
 * True when a change to `paths` (as the vault's watcher reports them) may change the banner image.
 * Its focal point is in the settings file (affectsBannerFocus).
 */
export function affectsBanner(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => path === '' || path === META_DIR || isBannerPath(path))
}

/** True when a change to `paths` may change the banner's focal point. */
export function affectsBannerFocus(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => path === '' || path === META_DIR || path === SETTINGS_PATH)
}

/**
 * The banner, read and checked: null when there is none; with two copies (a sync), the newest.
 * Anything wrong with it is a problem, never an exception; other storage failures are passed on.
 */
export function readBanner(
  fs: VaultFS,
): Promise<{ file: BannerFile } | { problem: BannerProblem } | null> {
  return readMetaImage(fs, BANNER)
}

function isUnit(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function validFocus(value: unknown): BannerFocus | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { x, y } = value as Record<string, unknown>
  return isUnit(x) && isUnit(y) ? { x, y } : null
}

/** The focal point in a settings file; the centre when there is none or it is not a point. */
export function bannerFocusOf(file: JsonObject): BannerFocus {
  return validFocus(sectionOf(file, 'profile')[FOCUS_KEY]) ?? { ...BANNER_CENTER }
}

/** The focal point of the banner; the centre when the settings say none. */
export async function readBannerFocus(fs: VaultFS): Promise<BannerFocus> {
  return bannerFocusOf((await readSettingsFile(fs)).file)
}

function checkedFocus(focus: BannerFocus): BannerFocus {
  const valid = validFocus(focus)
  if (valid === null) {
    throw new ProfileInputError('focus', 'the focal point must be inside the image (0 to 1)')
  }
  return valid
}

/**
 * Writes the point, or takes it out (null). An unreadable settings file is never written over: a
 * new point is refused (SettingsUnreadableError); taking it out leaves such a file as it is.
 */
function writeFocus(fs: VaultFS, focus: BannerFocus | null): Promise<void> {
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) {
      if (focus === null) return { next: null, result: undefined }
      throw new SettingsUnreadableError()
    }
    const profile = { ...sectionOf(file, 'profile') }
    if (focus === null) {
      if (!(FOCUS_KEY in profile)) return { next: null, result: undefined }
      const rest = Object.fromEntries(Object.entries(profile).filter(([key]) => key !== FOCUS_KEY))
      return { next: { ...file, profile: rest }, result: undefined }
    } else {
      profile[FOCUS_KEY] = { x: focus.x, y: focus.y }
    }
    return { next: { ...file, profile }, result: undefined }
  })
}

/**
 * Sets the focal point (each coordinate from 0 to 1; anything else is ProfileInputError `focus`,
 * nothing written), with the settings file's discipline (written over the version read, again over
 * a newer one, other keys kept). Returns it as written.
 */
export async function writeBannerFocus(fs: VaultFS, focus: BannerFocus): Promise<BannerFocus> {
  const valid = checkedFocus(focus)
  await writeFocus(fs, valid)
  return valid
}

/**
 * Sets (or replaces) the banner with `bytes`, whose type `fileName`'s extension tells, and its
 * focal point (the centre when not given): a new image starts from its own point, not the old
 * one's. Refused with ProfileInputError before anything is written: `type` (not PNG, JPEG, WebP,
 * GIF or SVG), `content` (the bytes do not start as that type, or there are none), `too-large`
 * (above PROFILE_LIMITS.bannerBytes), `focus`. Returns the image's path.
 */
export async function setBanner(
  fs: VaultFS,
  bytes: Uint8Array,
  fileName: string,
  focus: BannerFocus = BANNER_CENTER,
): Promise<VaultPath> {
  checkMetaImage(BANNER, bytes, fileName)
  const valid = checkedFocus(focus)
  // Its point could not be written: refused before the image is, so nothing changes.
  if ((await readSettingsFile(fs)).unreadable) throw new SettingsUnreadableError()
  const path = await writeMetaImage(fs, BANNER, bytes, fileName)
  await writeFocus(fs, valid)
  return path
}

/** Removes the banner (every banner file) and its focal point; the profile draws its pattern. */
export async function removeBanner(fs: VaultFS): Promise<void> {
  await removeMetaImage(fs, BANNER.stem)
  await writeFocus(fs, null)
}
