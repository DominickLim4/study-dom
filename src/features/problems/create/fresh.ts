import { pathKey } from '@/vault'
import type { VaultPath } from '@/platform/types'

// Problems just made by the guide, for the page's life: their workspace opens with a short
// "first steps" note until it is dismissed.

const fresh = new Set<string>()

export function markFresh(dir: VaultPath): void {
  fresh.add(pathKey(dir))
}

export function isFresh(dir: VaultPath): boolean {
  return fresh.has(pathKey(dir))
}

export function dismissFresh(dir: VaultPath): void {
  fresh.delete(pathKey(dir))
}
