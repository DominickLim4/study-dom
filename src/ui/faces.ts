/**
 * The faces the app can be read in, by role: the interface (the app's own words: buttons, lists,
 * panels), titles (the greeting, a note's title and its headings) and text (what is read in notes).
 * Jost is the app's own and comes with the first load; every other face is fetched the first time
 * something on screen uses it (its stylesheet, and through it its files, are loaded on demand), so
 * nothing here adds to the first load.
 *
 * Each face is bundled with the app under an open licence (SIL Open Font License 1.1), from
 * @fontsource or @fontsource-variable; nothing comes from a font service. Figures that update
 * (counters, timers) must be tabular (DESIGN.md): a face whose own figures are not ('study' below)
 * draws its digits from Jost ('Study Figures', in fonts.css), first in its stack in faces.css.
 * faces.test.ts checks both, and that each face has a fallback with matching metrics.
 */

export type FaceRole = 'interface' | 'title' | 'text'
/** The feel each face is chosen for: the app's own, cute and rounded, elegant, handwritten. */
export type FaceMood = 'neutral' | 'cute' | 'elegant' | 'hand'

export interface FaceInfo {
  id: string
  name: string
  kind: 'serif' | 'sans' | 'hand'
  mood: FaceMood
  roles: readonly FaceRole[]
  /** Where its figures come from: its own tabular ones, or Jost's ('Study Figures'). */
  figures: 'own' | 'study'
}

export const FACES = [
  // The five a note could pick before 2026-12-05, in their order.
  {
    id: 'bodoni',
    name: 'Bodoni Moda',
    kind: 'serif',
    mood: 'elegant',
    roles: ['title', 'text'],
    // Its "1" is a bare stem that reads as a capital I: figures from Jost (fonts.css).
    figures: 'study',
  },
  {
    id: 'fraunces',
    name: 'Fraunces',
    kind: 'serif',
    mood: 'neutral',
    roles: ['title', 'text'],
    figures: 'study',
  },
  {
    id: 'newsreader',
    name: 'Newsreader',
    kind: 'serif',
    mood: 'neutral',
    roles: ['title', 'text'],
    figures: 'own',
  },
  {
    id: 'jost',
    name: 'Jost',
    kind: 'sans',
    mood: 'neutral',
    roles: ['interface', 'title', 'text'],
    figures: 'own',
  },
  {
    id: 'bricolage',
    name: 'Bricolage Grotesque',
    kind: 'sans',
    mood: 'neutral',
    roles: ['interface', 'title', 'text'],
    figures: 'own',
  },
  // Cute and rounded.
  {
    id: 'nunito',
    name: 'Nunito',
    kind: 'sans',
    mood: 'cute',
    roles: ['interface', 'title', 'text'],
    figures: 'own',
  },
  {
    id: 'quicksand',
    name: 'Quicksand',
    kind: 'sans',
    mood: 'cute',
    roles: ['interface', 'title', 'text'],
    figures: 'study',
  },
  {
    id: 'fredoka',
    name: 'Fredoka',
    kind: 'sans',
    mood: 'cute',
    roles: ['interface', 'title'],
    figures: 'study',
  },
  // Wide and geometric: a title face; whole paragraphs or a whole interface in it tire the eye.
  {
    id: 'comfortaa',
    name: 'Comfortaa',
    kind: 'sans',
    mood: 'cute',
    roles: ['title'],
    figures: 'study',
  },
  // Elegant.
  {
    id: 'cormorant',
    name: 'Cormorant Garamond',
    kind: 'serif',
    mood: 'elegant',
    roles: ['title', 'text'],
    figures: 'own',
  },
  {
    id: 'playfair',
    name: 'Playfair Display',
    kind: 'serif',
    mood: 'elegant',
    roles: ['title'],
    figures: 'study',
  },
  {
    id: 'eb-garamond',
    name: 'EB Garamond',
    kind: 'serif',
    mood: 'elegant',
    roles: ['title', 'text'],
    figures: 'own',
  },
  {
    id: 'dm-serif',
    name: 'DM Serif Display',
    kind: 'serif',
    mood: 'elegant',
    roles: ['title'],
    figures: 'study',
  },
  // Handwritten, for titles only.
  {
    id: 'caveat',
    name: 'Caveat',
    kind: 'hand',
    mood: 'hand',
    roles: ['title'],
    figures: 'own',
  },
] as const satisfies readonly FaceInfo[]

export type FaceId = (typeof FACES)[number]['id']

export const FACE_IDS: readonly FaceId[] = FACES.map((face) => face.id)

export const FACE_MOODS: readonly FaceMood[] = ['neutral', 'cute', 'elegant', 'hand']

export function isFaceId(value: unknown): value is FaceId {
  return typeof value === 'string' && (FACE_IDS as readonly string[]).includes(value)
}

export function faceInfo(id: FaceId): FaceInfo {
  const found: FaceInfo | undefined = FACES.find((face) => face.id === id)
  if (found === undefined) throw new Error(`unknown face ${id}`)
  return found
}

/** The faces that may be used for `role`, in the registry's order. */
export function facesFor(role: FaceRole): readonly (FaceInfo & { id: FaceId })[] {
  return FACES.filter((face: FaceInfo) => face.roles.includes(role))
}

/** `value` when it is a face this version knows and may use for `role`; null otherwise. */
export function faceFor(role: FaceRole, value: unknown): FaceId | null {
  return isFaceId(value) && faceInfo(value).roles.includes(role) ? value : null
}

/** The CSS font-family of a face, for samples drawn in it (`font-family: var(...)`). */
export function faceFamily(id: FaceId): string {
  return `var(--face-${id})`
}

// Upright and italic where the face has one: the browser fetches an italic file only when italic
// text is on screen. Faces without an italic (Bricolage Grotesque, Quicksand, Fredoka) emphasise
// with the browser's slant of the upright; title-only faces carry no italic.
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
  nunito: () =>
    Promise.all([
      import('@fontsource-variable/nunito/wght.css'),
      import('@fontsource-variable/nunito/wght-italic.css'),
    ]),
  quicksand: () => import('@fontsource-variable/quicksand/wght.css'),
  fredoka: () => import('@fontsource-variable/fredoka/wght.css'),
  comfortaa: () => import('@fontsource-variable/comfortaa/wght.css'),
  cormorant: () =>
    Promise.all([
      import('@fontsource-variable/cormorant-garamond/wght.css'),
      import('@fontsource-variable/cormorant-garamond/wght-italic.css'),
    ]),
  playfair: () => import('@fontsource-variable/playfair-display/wght.css'),
  'eb-garamond': () =>
    Promise.all([
      import('@fontsource-variable/eb-garamond/wght.css'),
      import('@fontsource-variable/eb-garamond/wght-italic.css'),
    ]),
  'dm-serif': () => import('@fontsource/dm-serif-display/400.css'),
  caveat: () => import('@fontsource-variable/caveat/wght.css'),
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
