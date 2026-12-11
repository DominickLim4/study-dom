import type { Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { normalizePath, pathKey } from '@/vault'

// Where Roadmaps sends the person, as places, and how its addresses read below '#/tracks': the
// list, or a roadmap ('/<its note's path below tracks/>', each segment encoded). Light: the first
// load carries it.

export const TRACKS_ID = 'tracks'

/** Roadmaps' folder: every note below it is a roadmap (or an old track, read as one). */
export const TRACKS_FOLDER = 'tracks'

/** Where Roadmaps is shown: the list, or one roadmap. */
export type TracksLocation =
  | { kind: 'list' }
  /** `path` is the roadmap's note, 'tracks/<folders>/<name>.md'. */
  | { kind: 'track'; path: VaultPath }

const LIST: TracksLocation = { kind: 'list' }

/** A note of tracks/ from the segments below it; null for anything else (a path out of tracks/). */
function roadmapPath(below: readonly string[]): VaultPath | null {
  if (below.length === 0) return null
  try {
    const path = normalizePath(`${TRACKS_FOLDER}/${below.join('/')}`)
    return /\.md$/iu.test(path) ? path : null
  } catch {
    return null
  }
}

/** Never throws: anything it does not understand is the list. */
export function parseTracks(path: readonly string[]): TracksLocation {
  const roadmap = roadmapPath(path)
  return roadmap === null ? LIST : { kind: 'track', path: roadmap }
}

export function formatTracks(location: TracksLocation): { path: string[]; query: string } {
  return {
    path: location.kind === 'track' ? location.path.split('/').slice(1) : [],
    query: '',
  }
}

/** The roadmap whose note is at `path` (any note below tracks/); null otherwise. */
export function trackOfPath(path: VaultPath): TracksLocation | null {
  const [top, ...below] = path.split('/')
  if (top === undefined || pathKey(top) !== TRACKS_FOLDER) return null
  const roadmap = roadmapPath(below)
  return roadmap === null ? null : { kind: 'track', path: roadmap }
}

function placeOf(location: TracksLocation): Place {
  const { path, query } = formatTracks(location)
  return { name: 'module', module: TRACKS_ID, path, query }
}

export function listPlace(): Place {
  return placeOf(LIST)
}

export function trackPlace(path: VaultPath): Place {
  return placeOf({ kind: 'track', path })
}
