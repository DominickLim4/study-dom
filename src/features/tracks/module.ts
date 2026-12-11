import { Route as RouteIcon } from 'lucide-react'
import {
  contribute,
  defineModule,
  focusedPlace,
  go,
  noteAccessorySlot,
  type AnyModule,
} from '@/kernel'
import { pathKey } from '@/vault'
import { tracksLabels as text } from './labels'
import {
  TRACKS_FOLDER,
  TRACKS_ID,
  formatTracks,
  listPlace,
  parseTracks,
  trackOfPath,
  type TracksLocation,
} from './places'
import { TracksProvider } from './provider'
import { askNewCategory, importRoadmap, markFocusedNoteStudied, newRoadmap } from './requests'
import { TrackAccessory } from './track-accessory'

// Roadmaps (one note of tracks/ per roadmap) as the app sees it before its screens are loaded:
// where it lives in the address bar, its commands, its place in the navigation, in "Novo", in the
// opening and in the menu bar, its guide, the provider that records what is marked and shows the
// "Novo roadmap" guide, and the bar of a roadmap's note. The screens come on demand from ./route.
// This file stays light: it never imports ./index, ./area, the screens, the guide or the vault's
// lazy readers.
//
// A roadmap's pane is titled by the area, as before: no `title`. Two panes may show the same
// roadmap: no `single`. Its map is about no note (the focus timer has no subject there): no
// `pathOf`. The title of a roadmap's note stays in the app's catalog until the index is a
// module's (phase B2), so the focus timer keeps naming a session on that note by it.

export { TRACKS_ID, type TracksLocation } from './places'

export const tracksModule: AnyModule = defineModule<TracksLocation>({
  id: TRACKS_ID,
  label: text.name,
  route: {
    location: {
      parse: parseTracks,
      format: formatTracks,
      // Any note of tracks/, asked for as what it is, is its roadmap's map.
      ofPath: trackOfPath,
      recentKey: (location) =>
        location.kind === 'track' ? `roadmap:${pathKey(location.path)}` : null,
      // The list; never a roadmap's map.
      startsTour: (location) => location.kind === 'list',
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.TracksRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
  },
  provider: { Provider: TracksProvider },
  nav: {
    group: 'library',
    order: 30,
    icon: RouteIcon,
    opening: { order: 30, text: text.opening },
  },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.tracks',
      title: text.goTracks,
      group: 'navigation',
      area: true,
      keywords: ['roadmaps', 'roadmap', 'trilhas', 'trilha', 'mapa', 'tracks'],
      run: () => {
        go(listPlace())
      },
    },
    {
      id: 'tracks.new',
      title: text.newTrack,
      area: true,
      keywords: ['roadmap', 'novo', 'criar', 'modelo', 'ia', 'mapa', 'trilha', 'roteiro', 'track'],
      run: newRoadmap,
    },
    {
      id: 'tracks.import',
      title: text.importTrack,
      area: true,
      keywords: ['roadmap', 'importar', 'colar', 'claude', 'chatgpt', 'ia', 'trilha', 'import'],
      run: importRoadmap,
    },
    {
      id: 'tracks.newCategory',
      title: text.newCategory,
      area: true,
      keywords: ['roadmap', 'categoria', 'nova', 'grupo', 'seção', 'organizar', 'category'],
      // The list opens the dialog once it shows.
      run: () => {
        askNewCategory()
        go(listPlace())
      },
    },
    {
      // Declared, not registered by the provider, to keep its place after the others; it stays
      // when the area is hidden (a note is marked from anywhere).
      id: 'tracks.studied',
      title: text.markStudied,
      keywords: ['estudada', 'marcar', 'nota', 'roadmap', 'trilha', 'studied'],
      when: () => focusedPlace()?.name === 'note',
      run: markFocusedNoteStudied,
    },
  ],
  create: [{ command: 'tracks.new', label: text.newItem, section: 1, order: 50 }],
  // Its guide keeps the id 'tracks': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.list, target: 'tracks-list' },
      { ...text.tour.create, target: 'tracks-new' },
      { ...text.tour.organize, target: 'tracks-more' },
      { ...text.tour.mark, target: null },
    ],
  },
  folders: [TRACKS_FOLDER],
  slots: [contribute(noteAccessorySlot, 'track', TrackAccessory)],
})
