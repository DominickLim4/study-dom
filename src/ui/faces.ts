/**
 * The faces a note can be read in, for its titles and for its text. Jost is the app's own and comes
 * with the first load; the others are fetched the first time a note or the device default uses
 * them (their stylesheets, and through them their files, are loaded on demand).
 */
export const FACES = [
  { id: 'bodoni', name: 'Bodoni Moda', kind: 'serif' },
  { id: 'fraunces', name: 'Fraunces', kind: 'serif' },
  { id: 'newsreader', name: 'Newsreader', kind: 'serif' },
  { id: 'jost', name: 'Jost', kind: 'sans' },
  { id: 'bricolage', name: 'Bricolage Grotesque', kind: 'sans' },
] as const satisfies readonly { id: string; name: string; kind: 'serif' | 'sans' }[]

export type FaceId = (typeof FACES)[number]['id']
export type FaceInfo = (typeof FACES)[number]

export const FACE_IDS: readonly FaceId[] = FACES.map((face) => face.id)

export function isFaceId(value: unknown): value is FaceId {
  return typeof value === 'string' && (FACE_IDS as readonly string[]).includes(value)
}

export function faceInfo(id: FaceId): FaceInfo {
  const found = FACES.find((face) => face.id === id)
  if (found === undefined) throw new Error(`unknown face ${id}`)
  return found
}

/** The CSS font-family of a face, for samples drawn in it (`font-family: var(...)`). */
export function faceFamily(id: FaceId): string {
  return `var(--face-${id})`
}

// Upright and italic: the browser fetches an italic file only when italic text is on screen.
// Bricolage Grotesque has no italic; its emphasis is the browser's slant of the upright.
const LOADERS: Record<FaceId, (() => Promise<unknown>) | null> = {
  jost: null,
  // Its figures stay Jost's ('Study Figures', in fonts.css, first in --font-serif).
  bodoni: () =>
    Promise.all([
      import('@fontsource-variable/bodoni-moda/opsz.css'),
      import('@fontsource-variable/bodoni-moda/opsz-italic.css'),
    ]),
  fraunces: () =>
    Promise.all([
      import('@fontsource-variable/fraunces/opsz.css'),
      import('@fontsource-variable/fraunces/opsz-italic.css'),
    ]),
  newsreader: () =>
    Promise.all([
      import('@fontsource-variable/newsreader/opsz.css'),
      import('@fontsource-variable/newsreader/opsz-italic.css'),
    ]),
  bricolage: () => import('@fontsource-variable/bricolage-grotesque/opsz.css'),
}

const loading = new Map<FaceId, Promise<void>>()

/**
 * Makes `id` available to the page: loads its stylesheet once. Never rejects: a face that cannot
 * be fetched (offline before it was ever downloaded) shows in its fallback, and the next call
 * tries again.
 */
export function loadFace(id: FaceId): Promise<void> {
  const load = LOADERS[id]
  if (load === null) return Promise.resolve()
  let promise = loading.get(id)
  if (promise === undefined) {
    promise = load().then(
      () => undefined,
      () => {
        loading.delete(id)
      },
    )
    loading.set(id, promise)
  }
  return promise
}
