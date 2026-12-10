import { getModules } from '@/kernel'
import { arrangeNavigation, flattenNavigation, type NavigationEntry } from '@/vault'
import type { Route } from '@/app/router'
import { strings } from '@/app/strings'

// The app's areas, grouped by default in the order a study day goes: what is due now (Hoje), what
// one studies from (Biblioteca), what one practises (Prática), then what one writes about it
// (Escrita); Configurações apart, at the bottom. The person may reorder them, move them between
// groups and hide them (`navigation.items` in the vault's settings, see '@/vault'): everything that
// lists the areas (sidebar, menu bar, phone menu, "Novo", the palette, Início, the guides) reads
// the layout made here by navLayoutOf. A new area needs only its place in NAV_GROUPS, its route,
// label and icon, and its commands in AREA_COMMANDS: a layout saved before it shows it at the end
// of its group.

export type Destination =
  | 'home'
  | 'tasks'
  | 'review'
  | 'notes'
  | 'courses'
  | 'tracks'
  | 'decks'
  | 'readings'
  | 'problems'
  | 'questions'
  | 'blog'

/** The destinations that can carry a count: a queue that asks for action today. */
export type Counted = 'tasks' | 'review'

export type NavGroupId = 'today' | 'library' | 'practice' | 'writing'

export interface NavGroup {
  id: NavGroupId
  label: string
  items: readonly Destination[]
}

/** The groups and their areas as the app ships them; the first area (Início) is always first. */
export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'today', label: strings.nav.groups.today, items: ['home', 'tasks', 'review'] },
  {
    id: 'library',
    label: strings.nav.groups.library,
    items: ['notes', 'courses', 'tracks', 'decks', 'readings'],
  },
  { id: 'practice', label: strings.nav.groups.practice, items: ['problems', 'questions'] },
  { id: 'writing', label: strings.nav.groups.writing, items: ['blog'] },
]

/** Where each destination goes when chosen in the sidebar. */
export function destinationRoute(name: Destination | 'settings'): Route {
  switch (name) {
    case 'home':
      return { name: 'home' }
    case 'tasks':
      return { name: 'tasks', view: null }
    case 'review':
      return { name: 'review', start: false }
    case 'notes':
      return { name: 'notes', resume: true }
    case 'courses':
      return { name: 'courses' }
    case 'tracks':
      return { name: 'tracks' }
    case 'decks':
      return { name: 'decks', category: 'flashcards' }
    case 'readings':
      return { name: 'module', module: 'readings', path: [], query: '' }
    case 'problems':
      return { name: 'problems' }
    case 'questions':
      return { name: 'questions' }
    case 'blog':
      return { name: 'blog', label: null, month: null, page: 1 }
    case 'settings':
      return { name: 'settings', section: 'aparencia' }
  }
}

/** The areas of the app itself: its destinations, Configurações and Perfil. */
export const CORE_AREAS: readonly (Destination | 'settings' | 'profile')[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  'settings',
  'profile',
]

const CORE_AREA_SET: ReadonlySet<string> = new Set(CORE_AREAS)

declare const moduleAreaBrand: unique symbol
/**
 * A module's area: its id. The registry keeps it apart from the app's own areas, so a string that
 * is not one of those is a module's. Until the navigation reads the registry (B1, T6), a module's
 * area is named by the module and is never among the hidden ones.
 */
export type ModuleAreaId = string & { readonly [moduleAreaBrand]: true }

/** The area a route belongs to: one of the app's, or a module's. */
export type RouteArea = Destination | 'settings' | 'profile' | ModuleAreaId

export function isModuleArea(area: RouteArea): area is ModuleAreaId {
  return !CORE_AREA_SET.has(area)
}

/**
 * The sidebar destination a route belongs to: a problem to Problemas, a course to Cursos, a track
 * to Trilhas; a note, a file or a drawing to Notas, unless it lives in a course, a problem or a
 * track, which it then belongs to (a lesson knows its course).
 */
export function areaOf(route: Route): RouteArea {
  switch (route.name) {
    case 'module':
      return route.module as ModuleAreaId
    case 'problem':
    case 'problems':
      return 'problems'
    case 'course':
    case 'courses':
      return 'courses'
    case 'track':
    case 'tracks':
      return 'tracks'
    case 'deck':
      return 'decks'
    case 'post':
      return 'blog'
    case 'note':
    case 'file':
    case 'drawing': {
      const top = route.path.slice(0, route.path.indexOf('/')).toLowerCase()
      if (top === 'courses') return 'courses'
      if (top === 'problems') return 'problems'
      if (top === 'questions') return 'questions'
      if (top === 'tracks') return 'tracks'
      if (top === 'flashcards') return 'decks'
      if (top === 'blog') return 'blog'
      return 'notes'
    }
    case 'trash':
      return 'notes'
    case 'study':
      return 'home'
    // Saúde dos dados is reached from Configurações › Dados.
    case 'health':
      return 'settings'
    default:
      return route.name
  }
}

export function destinationLabel(name: RouteArea): string {
  if (isModuleArea(name)) return getModules().byId(name)?.label ?? name
  return strings.nav[name]
}

/** The name a count adds to its destination's link: "Revisão, 4 para hoje". */
export function countLabel(name: Counted, count: number): string {
  return name === 'review' ? strings.nav.counts.review(count) : strings.nav.counts.tasks(count)
}

/** A count is shown only when something waits: zero and unknown show nothing. */
export function shownCount(count: number | null | undefined): number | null {
  return count === null || count === undefined || count <= 0 ? null : count
}

// ---- the layout the person chose ---------------------------------------------------------------

/** Always first and always shown: the way back to the start. */
export const PINNED_DESTINATION: Destination = 'home'

const DESTINATIONS: ReadonlySet<string> = new Set(NAV_GROUPS.flatMap((group) => group.items))
const GROUP_LABELS: ReadonlyMap<string, string> = new Map(
  NAV_GROUPS.map((group) => [group.id, group.label]),
)

function isDestination(id: string): id is Destination {
  return DESTINATIONS.has(id)
}

function isGroupId(id: string): id is NavGroupId {
  return GROUP_LABELS.has(id)
}

/** The navigation as the person arranged it. */
export interface NavLayout {
  /** Every divider and area in order, hidden ones marked: what "Áreas do app" lists and saves. */
  entries: readonly NavigationEntry[]
  /** The groups to show, with their shown areas only; a group with none is left out. */
  groups: readonly NavGroup[]
  hidden: ReadonlySet<Destination>
}

/** The layout from the list kept in the vault's settings (null: none chosen, the default). */
export function navLayoutOf(stored: readonly NavigationEntry[] | null): NavLayout {
  const arranged = arrangeNavigation(stored, NAV_GROUPS)
  const hidden = new Set<Destination>()
  const groups: NavGroup[] = []
  for (const group of arranged) {
    if (!isGroupId(group.id)) continue
    const items: Destination[] = []
    for (const area of group.areas) {
      if (!isDestination(area.id)) continue
      if (area.hidden && isHideable(area.id)) hidden.add(area.id)
      else items.push(area.id)
    }
    if (items.length > 0)
      groups.push({ id: group.id, label: GROUP_LABELS.get(group.id) ?? '', items })
  }
  return { entries: flattenNavigation(arranged), groups, hidden }
}

export const DEFAULT_NAV_LAYOUT: NavLayout = navLayoutOf(null)

export function isHideable(name: Destination): boolean {
  return name !== PINNED_DESTINATION
}

function withHidden(layout: NavLayout, name: Destination, hidden: boolean): NavigationEntry[] {
  return layout.entries.map((entry) =>
    'area' in entry && entry.area === name
      ? hidden && isHideable(name)
        ? { area: name, hidden: true }
        : { area: name }
      : entry,
  )
}

/** The list with `name` hidden (Início never is). */
export function hideArea(layout: NavLayout, name: Destination): NavigationEntry[] {
  return withHidden(layout, name, true)
}

/** The list with `name` shown again, where it was. */
export function showArea(layout: NavLayout, name: Destination): NavigationEntry[] {
  return withHidden(layout, name, false)
}

/**
 * The palette's commands of each area that go to it or make something in it: hidden with the area
 * (the palette and "Novo" leave them out). What an area holds still opens from a link or a search.
 */
export const AREA_COMMANDS: Readonly<Record<Destination, readonly string[]>> = {
  home: [],
  tasks: ['nav.tasks', 'tasks.capture'],
  review: ['nav.review', 'review.start'],
  // The tree's own commands go with it; those of an open note stay (a note still opens from a link
  // or a search), and so does the trash, which holds what every area moves there.
  notes: [
    'nav.notes',
    'notes.new',
    'notes.daily',
    'drawings.new',
    'files.new-folder',
    'files.view',
  ],
  courses: ['nav.courses', 'courses.new', 'courses.import'],
  tracks: ['nav.tracks', 'tracks.new', 'tracks.import', 'tracks.newCategory'],
  decks: ['nav.decks', 'decks.new', 'decks.newCategory'],
  readings: ['nav.readings', 'readings.new'],
  problems: ['nav.problems', 'problems.new'],
  questions: [
    'nav.questions',
    'questions.new',
    'questions.newTopic',
    'questions.import',
    'questions.generate',
  ],
  blog: ['nav.blog', 'blog.newPost'],
}

/** Hiding an area from the navigation, and opening "Áreas do app" in Configurações. */
export interface AreaActions {
  hide: (name: Destination) => void
  organize: () => void
}

/** The ids of the commands of every hidden area. */
export function hiddenCommands(layout: NavLayout): ReadonlySet<string> {
  return new Set([...layout.hidden].flatMap((name) => AREA_COMMANDS[name]))
}

/** The hidden area a route belongs to; null when its area is shown (or is not one that hides). */
export function hiddenAreaOf(layout: NavLayout, route: Route): Destination | null {
  const area = areaOf(route)
  if (area === 'settings' || area === 'profile' || isModuleArea(area)) return null
  return layout.hidden.has(area) ? area : null
}
