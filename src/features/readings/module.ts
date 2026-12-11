import { BookMarked } from 'lucide-react'
import { defineModule, go, type AnyModule } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { normalizePath, pathKey } from '@/vault'
import { setCreating } from './creating'
import { readingsLabels as text } from './labels'

// Leituras (the reading queue) as the app sees it before its screen is loaded: where it lives in the
// address bar, its commands, its place in the navigation and in "Novo". The screen comes on demand
// from ./route. This file stays light: it never imports ./index, the screen or its texts.

export const READINGS_ID = 'readings'

/**
 * Where the queue is shown: by itself, or at one reading (its note's path), whose row is brought
 * into view and focused. '#/leituras' and '#/leituras/<path>'.
 */
export interface ReadingsLocation {
  reading: VaultPath | null
}

const QUEUE: ReadingsLocation = { reading: null }

/** A note of the vault from the decoded segments below '/leituras'; null for anything else. */
function readingPath(path: readonly string[]): VaultPath | null {
  if (path.length === 0) return null
  try {
    const joined = normalizePath(path.join('/'))
    return joined !== '' && /\.md$/iu.test(joined) ? joined : null
  } catch {
    return null
  }
}

const goToQueue = () => {
  go({ name: 'module', module: READINGS_ID })
}

export const readingsModule: AnyModule = defineModule<ReadingsLocation>({
  id: READINGS_ID,
  label: text.name,
  route: {
    location: {
      slug: 'leituras',
      parse: (path) => {
        const reading = readingPath(path)
        return reading === null ? QUEUE : { reading }
      },
      format: (location) => ({
        path: location.reading === null ? [] : location.reading.split('/'),
        query: '',
      }),
      // The key the palette's recent list has kept for a reading since before Leituras was a
      // module: a device's stored list keeps working.
      recentKey: (location) =>
        location.reading === null ? null : `reading:${pathKey(location.reading)}`,
      // The queue is the same screen with or without a reading to show.
      startsTour: () => true,
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.ReadingsRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
  },
  nav: { group: 'library', order: 50, icon: BookMarked },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.readings',
      title: text.goReadings,
      group: 'navigation',
      area: true,
      keywords: ['leituras', 'leitura', 'fila', 'ler', 'artigos', 'vídeos', 'livros', 'reading'],
      run: goToQueue,
    },
    {
      id: 'readings.new',
      title: text.newReading,
      area: true,
      keywords: ['leitura', 'nova', 'criar', 'artigo', 'vídeo', 'livro', 'link', 'ler depois'],
      run: () => {
        setCreating(true)
        goToQueue()
      },
    },
  ],
  create: [{ command: 'readings.new', label: text.newItem, section: 0, order: 40 }],
  // Its guide keeps the id 'readings': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.shelves, target: 'readings-shelves' },
      { ...text.tour.newReading, target: 'readings-new' },
      { ...text.tour.annotate, target: null },
    ],
  },
})
