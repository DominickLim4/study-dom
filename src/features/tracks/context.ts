import { createContext, useContext, useMemo } from 'react'
import { placeHref, useModuleHost, usePane, type Place } from '@/kernel'
import type { ItemTarget } from './data'
import { trackPlace } from './places'
import type { TracksServices } from './screens'

// What Roadmaps' provider (./provider) gives its screens (./route) and the bar of a roadmap's note
// (./track-accessory): the log's two records (a note studied, a block marked). Apart from the
// provider so that the screens' code, loaded on demand, does not carry the provider's.

export interface Tracks {
  /** Records a `studied` event for the note with this id, and says how it went. */
  markStudied: TracksServices['markStudied']
  /** Records a hand mark on a block of a roadmap. */
  markNode: TracksServices['markNode']
}

export const TracksContext = createContext<Tracks | null>(null)

export function useTracks(): Tracks {
  const tracks = useContext(TracksContext)
  if (tracks === null) throw new Error('useTracks needs the TracksProvider above it')
  return tracks
}

/** The place that shows what an item of a roadmap leads to. */
function placeOfItem(target: ItemTarget): Place {
  switch (target.kind) {
    case 'note':
      return { name: 'note', path: target.path }
    case 'problem':
      // Its workspace: what Problemas shows of the problem's statement.
      return { name: 'item', path: `${target.dir}/problem.md` }
    case 'course':
      return target.module === undefined
        ? { name: 'course', course: target.dir }
        : { name: 'course', course: target.dir, module: target.module }
    case 'drawing':
    case 'file':
      return { name: 'file', path: target.path }
  }
}

/**
 * What the screens of Roadmaps need of the app, moving the pane they are shown in (or opening
 * beside it, with a modifier).
 */
export function useTracksServices(): TracksServices {
  const pane = usePane()
  const { announce } = useModuleHost()
  const { markStudied, markNode } = useTracks()
  return useMemo<TracksServices>(
    () => ({
      trackHref: (path) => placeHref(trackPlace(path)),
      openTrack: (path, beside) => {
        pane.go(trackPlace(path), { beside })
      },
      editTrack: (path, beside) => {
        pane.go({ name: 'note', path }, { beside })
      },
      openItem: (target, beside) => {
        pane.go(placeOfItem(target), { beside })
      },
      markStudied,
      markNode,
      announce: (message, tone) => {
        announce(message, tone)
      },
    }),
    [announce, markNode, markStudied, pane],
  )
}
