import type { ModuleMenu } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { quiet, withMeta } from '@/ui/menu-bar-entries'
import { tracksLabels } from './labels'
import type { TracksLocation } from './places'

// Roadmaps' menu in the menu bar: each roadmap with its blocks done, cut with "Ver todos". Read in
// the background from the vault's index, again after a block is marked (the event log), so this
// file loads when the bar is shown, never with ./module.

const text = tracksLabels.menu

/** What the menu lists of a roadmap: its note, its title and its blocks done of all. */
export interface TrackLine {
  path: VaultPath
  title: string
  done: number
  total: number
}

const all: TracksLocation = { kind: 'list' }

export const menu: ModuleMenu<TracksLocation, TrackLine[]> = {
  // A roadmap counts its blocks (see IndexedTrack.roadmap), not its items.
  read: async ({ index }) =>
    (await index.tracks()).map(({ path, title, roadmap }) => ({
      path,
      title,
      done: roadmap.done,
      total: roadmap.total,
    })),
  log: true,
  entries: (context, tracks) => {
    if (tracks === null) return [quiet('tracks-loading', text.reading)]
    if (tracks.length === 0) return [quiet('tracks-none', text.none)]
    return context.capped(
      'tracks',
      tracks.map((track) =>
        withMeta(
          context.item(`track:${track.path}`, track.title, { kind: 'track', path: track.path }),
          track.total === 0 ? undefined : text.progress(track.done, track.total),
          text.progressSpoken(track.title, track.done, track.total),
        ),
      ),
      all,
    )
  },
}
