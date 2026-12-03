import { useCallback, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import {
  pathKey,
  type IndexStatus,
  type IndexedTrack,
  type IndexedTrackItem,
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
  | { kind: 'course'; dir: VaultPath }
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
      return { kind: 'course', dir: folderOf(item.path) }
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
