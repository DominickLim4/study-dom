import { useCallback, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import {
  headingKey,
  pathKey,
  type IndexStatus,
  type IndexedTrack,
  type IndexedTrackItem,
  type RoadmapLink,
  type VaultIndex,
} from '@/vault'

export type TracksData =
  | { status: 'loading' }
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; tracks: IndexedTrack[] }

const readStatus = (index: VaultIndex): Promise<IndexStatus> => index.status()

/** Every track of the vault from the index, read again on every change it reports. */
export function useTracksData(): { data: TracksData; refresh: () => void } {
  const [version, setVersion] = useState(0)
  // A new reader for each `version`: useIndexData reads the index again when its reader changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => (index: VaultIndex) => index.tracks(), [version])
  const tracks = useIndexData(read)
  const status = useIndexData(readStatus)
  const refresh = useCallback(() => {
    setVersion((value) => value + 1)
  }, [])
  let data: TracksData
  if (tracks.status === 'ready') data = { status: 'ready', tracks: tracks.value }
  else if (tracks.status === 'error' || status.status === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'scanning') {
    data = { status: 'building', indexed: status.value.indexed, total: status.value.total }
  } else data = { status: 'loading' }
  return { data, refresh }
}

export function trackAt(tracks: readonly IndexedTrack[], path: VaultPath): IndexedTrack | null {
  const key = pathKey(path)
  return tracks.find((track) => pathKey(track.path) === key) ?? null
}

/** Where an item leads: the screen that shows it. */
export type ItemTarget =
  | { kind: 'note'; path: VaultPath }
  | { kind: 'problem'; dir: VaultPath }
  /** A course; with `module`, at that section (a heading of its outline). */
  | { kind: 'course'; dir: VaultPath; module?: string }
  | { kind: 'drawing'; path: VaultPath }
  | { kind: 'file'; path: VaultPath }

function folderOf(path: VaultPath): VaultPath {
  return path.slice(0, path.lastIndexOf('/'))
}

/** The screen of an item, or null for an unresolved link. */
export function itemTarget(item: IndexedTrackItem): ItemTarget | null {
  if (item.path === null) return null
  switch (item.kind) {
    case 'problem':
      return { kind: 'problem', dir: folderOf(item.path) }
    case 'course':
      return item.heading === undefined
        ? { kind: 'course', dir: folderOf(item.path) }
        : { kind: 'course', dir: folderOf(item.path), module: item.heading }
    case 'drawing':
      return { kind: 'drawing', path: item.path }
    case 'file':
      return { kind: 'file', path: item.path }
    case 'note':
    case 'lesson':
      return { kind: 'note', path: item.path }
    case 'unresolved':
      return null
  }
}

/**
 * Where the person is with an item, as information next to it: done, begun, not begun, or null
 * for an item without a state (a file, a link that leads nowhere, a note without an id).
 */
export type ItemSituation = 'done' | 'doing' | 'new'

export function itemSituation(item: IndexedTrackItem): ItemSituation | null {
  if (item.status === 'none') return null
  if (item.status === 'done') return 'done'
  return item.started === true ? 'doing' : 'new'
}

/** The block's items, in the order of the block (see IndexedRoadmapNode.items). */
export function blockItems(track: IndexedTrack | null, key: string): IndexedTrackItem[] {
  if (track === null) return []
  const node = track.nodes.find((other) => other.key === key)
  if (node === undefined) return []
  return node.items.flatMap((at) => {
    const item = track.items[at]
    return item === undefined ? [] : [item]
  })
}

/** True when two links point to the same thing (target and heading, case ignored). */
export function sameLinks(a: RoadmapLink, b: RoadmapLink): boolean {
  return (
    a.target.toLowerCase() === b.target.toLowerCase() &&
    headingKey(a.heading ?? '') === headingKey(b.heading ?? '')
  )
}

/**
 * The index's item for each of a block's links: from the block's items (`own`), else from the
 * whole track's (`all`); a link written another way than the item (another path to the same file)
 * takes the block's item at its place when the block has as many items as links and no other link
 * took it. Undefined for a link the index does not know yet (just written).
 */
export function linkItems(
  links: readonly RoadmapLink[],
  own: readonly IndexedTrackItem[],
  all: readonly IndexedTrackItem[],
): (IndexedTrackItem | undefined)[] {
  const found = links.map(
    (link) =>
      own.find((item) => sameLinks(item, link)) ?? all.find((item) => sameLinks(item, link)),
  )
  if (own.length !== links.length) return found
  const taken = new Set(found)
  return found.map((item, at) => {
    const placed = own[at]
    return item ?? (placed !== undefined && !taken.has(placed) ? placed : undefined)
  })
}
