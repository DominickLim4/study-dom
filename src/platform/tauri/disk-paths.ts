import type { VaultPath } from '@/platform/types'
import { isValidName, normalizePath } from '@/vault/paths'

function trimSeparator(root: string, separator: string): string {
  return root.length > 1 && root.endsWith(separator) ? root.slice(0, -1) : root
}

/**
 * Files the systems keep in folders on their own. Windows: Explorer's settings and picture
 * previews. macOS: Finder's settings and a folder's localized name. Compared without case. The
 * same rule on every computer: a vault synced from a Mac to a PC carries them along.
 */
const SYSTEM_CLUTTER = new Set(['desktop.ini', 'thumbs.db', '.ds_store', '.localized'])

/**
 * A file a system makes in folders by itself: never part of the vault, never its content. Also
 * the attributes macOS keeps beside each file on a disk that cannot hold them ("._name", on a pen
 * drive or a network folder), and a folder's custom icon ("Icon" and a carriage return).
 */
export function isSystemClutter(name: string): boolean {
  return SYSTEM_CLUTTER.has(name.toLowerCase()) || name.startsWith('._') || name === 'Icon\r'
}

/**
 * The system path of a vault path under the vault folder `root`. The vault path is checked first
 * by the vault's own name rules, which already refuse '..', '.', separators of any system, drive
 * letters (':') and reserved device names: nothing outside the folder can be named.
 */
export function toSystemPath(root: string, path: VaultPath, separator: '\\' | '/'): string {
  const checked = normalizePath(path)
  const base = trimSeparator(root, separator)
  return checked === '' ? base : base + separator + checked.split('/').join(separator)
}

/**
 * The vault path of a system path a watcher reported, or null when it is not part of the vault:
 * outside the folder, with a name the vault never makes (a temporary file of a write), or a file
 * a system keeps in folders by itself. On Windows the folder part is compared without case, as the
 * system compares it; everywhere, whatever Unicode form either path is in (a Mac may report a name
 * in the form its disk keeps).
 */
export function fromSystemPath(
  root: string,
  reported: string,
  separator: '\\' | '/',
): VaultPath | null {
  const base = trimSeparator(root, separator).normalize('NFC')
  const systemPath = reported.normalize('NFC')
  const head = systemPath.slice(0, base.length)
  const sameFolder = separator === '\\' ? head.toLowerCase() === base.toLowerCase() : head === base
  if (!sameFolder) return null
  const rest = systemPath.slice(base.length)
  if (rest === '') return ''
  if (!rest.startsWith(separator)) return null
  const names = rest
    .slice(1)
    .split(separator)
    .map((name) => name.normalize('NFC'))
  const last = names.at(-1) ?? ''
  return names.every(isValidName) && !isSystemClutter(last) ? names.join('/') : null
}
