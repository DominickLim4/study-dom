import type { VaultPath } from '@/platform/types'
import { isCourseImagePath } from '@/vault'

// URLs for the images of the vault, for <img> elements. An image from the vault is not trusted:
// an SVG can hold scripts. Drawn by an <img> it runs none, but an object URL (blob:) belongs to
// the app's origin, and opened on its own ("open image in a new tab") an SVG there runs its
// scripts as the app, with the vault's storage at hand. An SVG is therefore given as a data: URL:
// browsers do not open one as a page of the app (a data: document has an origin of its own, and
// pages may not navigate the window to one). Other images stay object URLs.

const SVG_TYPE = /^image\/svg\+xml(?:[;\s]|$)/iu
const CHUNK = 0x8000

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK))
  }
  return btoa(binary)
}

/** A URL that shows `bytes` of image type `type` in an <img>; pair it with revokeImageUrl. */
export function imageUrl(bytes: Uint8Array, type: string): string {
  if (SVG_TYPE.test(type.trim())) return `data:image/svg+xml;base64,${base64(bytes)}`
  // A copy into a fresh buffer: Blob wants an ArrayBuffer, not a view of a shared one.
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }))
}

/** Lets go of a URL made by imageUrl (a data: URL holds nothing to let go of). */
export function revokeImageUrl(url: string): void {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}

/** URLs of vault images for the views that show them. */
export interface ImageUrls {
  /** The URL of the image at `path`; each call is paired with one release, also when it fails. */
  acquire(path: VaultPath): Promise<string>
  release(path: VaultPath): void
}

export interface SharedImageUrls extends ImageUrls {
  dispose(): void
}

/**
 * The images of a lesson, read the same way whether it is read or written: an image of a course's
 * assets/ folder through `course` (with the course's checks), any other vault image through
 * `general` (as a note shows it).
 */
export function lessonImageUrls(course: ImageUrls, general: ImageUrls): ImageUrls {
  const pick = (path: VaultPath) => (isCourseImagePath(path) ? course : general)
  return {
    acquire: (path) => pick(path).acquire(path),
    release: (path) => {
      pick(path).release(path)
    },
  }
}

/**
 * URLs of vault images shared between the views that show them (each read once), let go of once
 * none shows them. `read` gives an image's bytes and type, after whatever checks the caller makes;
 * a read that fails rejects each view that asked, and the next view to ask reads again.
 */
export function createSharedImageUrls(
  read: (path: VaultPath) => Promise<{ bytes: Uint8Array; type: string }>,
): SharedImageUrls {
  const entries = new Map<VaultPath, { count: number; url: Promise<string> }>()
  // Views still holding a read that failed, by path: their releases are theirs, never the count
  // of a later read of the same path (which would let go of its URL while a view shows it).
  const failedHolds = new Map<VaultPath, number>()
  const letGo = (url: Promise<string>) => {
    url.then(revokeImageUrl, () => undefined)
  }
  return {
    acquire(path) {
      let entry = entries.get(path)
      if (entry === undefined) {
        const url = read(path).then(({ bytes, type }) => imageUrl(bytes, type))
        const created = { count: 0, url }
        entry = created
        entries.set(path, created)
        url.catch(() => {
          if (entries.get(path) !== created) return
          entries.delete(path)
          if (created.count > 0) failedHolds.set(path, (failedHolds.get(path) ?? 0) + created.count)
        })
      }
      entry.count++
      return entry.url
    },
    release(path) {
      const failed = failedHolds.get(path) ?? 0
      if (failed > 0) {
        if (failed === 1) failedHolds.delete(path)
        else failedHolds.set(path, failed - 1)
        return
      }
      const entry = entries.get(path)
      if (entry === undefined) return
      entry.count--
      if (entry.count > 0) return
      entries.delete(path)
      letGo(entry.url)
    },
    dispose() {
      for (const entry of entries.values()) letGo(entry.url)
      entries.clear()
      failedHolds.clear()
    },
  }
}
