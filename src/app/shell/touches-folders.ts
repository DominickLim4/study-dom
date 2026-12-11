import type { VaultPath } from '@/platform/types'
import { pathKey } from '@/vault'

/** Whether a change at these paths may change what a module keeping `folders` reads. */
export function touchesFolders(paths: readonly VaultPath[], folders: readonly string[]): boolean {
  // None known, or the whole vault: every module's.
  if (paths.length === 0 || paths.includes('')) return true
  return paths.some((path) => folders.includes(pathKey(path.split('/')[0] ?? '')))
}
