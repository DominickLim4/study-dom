import { VaultFsError, type VaultPath } from '@/platform/types'

// Names follow the strictest rules among the platforms a vault travels to (Windows, macOS, the
// browser's private file system), so a vault written anywhere opens everywhere.
const forbiddenCharacters = /[<>:"/\\|?*\p{Cc}]/u
const reservedDeviceNames = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/iu
// Chromium keeps an in-progress write next to the file as '<name>.crswap' and lists it; a vault
// file with that suffix could not be told apart from that temporary file.
const browserSwapSuffix = /\.crswap$/iu

export function isValidName(name: string): boolean {
  if (name === '' || name === '.' || name === '..') return false
  if (forbiddenCharacters.test(name)) return false
  if (name.endsWith('.') || name.endsWith(' ')) return false
  if (browserSwapSuffix.test(name)) return false
  const stem = (name.split('.')[0] ?? '').trimEnd()
  return !reservedDeviceNames.test(stem)
}

export function normalizePath(input: string): VaultPath {
  const path = input.normalize('NFC')
  if (path === '') return ''
  for (const name of path.split('/')) {
    if (!isValidName(name)) {
      throw new VaultFsError('invalid-path', input, { detail: `invalid name "${name}"` })
    }
  }
  return path
}

export function joinPath(...parts: string[]): VaultPath {
  return normalizePath(parts.filter((part) => part !== '').join('/'))
}

export function dirname(path: VaultPath): VaultPath {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

export function basename(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** Identity of a path for collision checks: two paths with the same key cannot coexist in a vault. */
export function pathKey(path: VaultPath): string {
  return path.normalize('NFC').toLowerCase().normalize('NFC')
}
