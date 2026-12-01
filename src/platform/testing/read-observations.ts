// Test-only: versions of a file that a torn read cannot pass for, and what a read returned,
// summed up small enough to send from a worker. Each version is one letter repeated; a read that
// mixes versions, cuts one short or sees bytes not written yet is not uniform or has another length.
import type { Stat, VaultPath } from '@/platform/types'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

export function versionContent(version: number, length: number): string {
  return LETTERS.charAt(version % LETTERS.length).repeat(length)
}

export interface ReadObservation {
  path: VaultPath
  /** The first byte, or -1 for an empty read. */
  first: number
  length: number
  uniform: boolean
  stat: Stat
}

export interface WrittenVersion {
  first: number
  length: number
  stat: Stat
}

export function observe(
  path: VaultPath,
  content: Uint8Array | string,
  stat: Stat,
): ReadObservation {
  const at = (index: number) =>
    typeof content === 'string' ? content.charCodeAt(index) : (content[index] ?? -1)
  const first = content.length === 0 ? -1 : at(0)
  let uniform = true
  for (let index = 1; index < content.length && uniform; index++) uniform = at(index) === first
  return { path, first, length: content.length, uniform, stat }
}

export function written(path: VaultPath, content: string, stat: Stat): WrittenVersion {
  const { first, length } = observe(path, content, stat)
  return { first, length, stat }
}

/** The observations that are not exactly one written version of their file, with its stat. */
export function tornReads(
  observations: readonly ReadObservation[],
  versions: ReadonlyMap<VaultPath, readonly WrittenVersion[]>,
): ReadObservation[] {
  return observations.filter(
    (read) =>
      !read.uniform ||
      !(versions.get(read.path) ?? []).some(
        (version) =>
          version.first === read.first &&
          version.length === read.length &&
          version.stat.size === read.stat.size &&
          version.stat.mtime === read.stat.mtime,
      ),
  )
}
