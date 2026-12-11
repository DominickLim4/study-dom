import {
  Braces,
  ClipboardCheck,
  GalleryVerticalEnd,
  GraduationCap,
  House,
  ListChecks,
  NotebookPen,
  Newspaper,
  Puzzle,
  Repeat,
  Route as RouteIcon,
  Settings,
} from 'lucide-react'
import {
  NAV_GROUP_IDS,
  getModules,
  type ModuleIcon,
  type ModuleRegistry,
  type NavGroupId,
} from '@/kernel'
import { arrangeNavigation, flattenNavigation, type NavigationEntry } from '@/vault'
import { routeOfPlace, type Route } from '@/app/router'
import { strings } from '@/app/strings'

// The app's areas, grouped by default in the order a study day goes: what is due now (Hoje), what
// one studies from (Biblioteca), what one practises (Prática), then what one writes about it
// (Escrita); Configurações apart, at the bottom. The person may reorder them, move them between
// groups and hide them (`navigation.items` in the vault's settings, see '@/vault'): everything that
// lists the areas (sidebar, menu bar, phone menu, "Novo", the palette, Início, the guides) reads
// the layout made here by navLayoutOf.
//
// An area is one of the app's own (APP_AREAS below) or a module's: a module with `nav` in its
// declaration. `areas()` joins the two, read from the module registry in use at the time of the
// call (never at import: the app is imported before its modules are installed). A new area of the
// app needs only its line in APP_AREAS; a module's, its `nav` and its commands with `area: true`.
// A layout saved before an area existed shows it at the end of its group.

/**
 * An area: one of the app's or the id of a module. Where a function says so, also 'settings'
 * (Configurações, apart at the bottom) and 'profile' (Perfil), which are not in the groups.
 */
export type AreaId = string

/** The areas of the app itself, which are not modules. */
export type AppAreaId =
  | 'home'
  | 'tasks'
  | 'review'
  | 'notes'
  | 'courses'
  | 'tracks'
  | 'decks'
  | 'problems'
  | 'questions'
  | 'blog'

/** The areas that can carry a count: a queue that asks for action today. */
export type Counted = 'tasks' | 'review'

export function isCounted(name: string): name is Counted {
  return name === 'tasks' || name === 'review'
}

export interface NavGroup {
  id: NavGroupId
  label: string
  items: readonly AreaId[]
}

/** An area as the navigation lists it. */
interface Area {
  id: AreaId
  group: NavGroupId
  /** Its place in its group, smaller first. */
  order: number
  label: string
  icon: ModuleIcon
  /** The palette's commands that go to it or make something in it: hidden with the area. */
  commands: readonly string[]
  /** Whether it is the app's own: in a tie of order, the app's comes first. */
  app: boolean
}

interface AppArea extends Omit<Area, 'app'> {
  id: AppAreaId
  /** Where it goes when chosen. */
  route: Route
}

/**
 * The app's own areas, each in its group at 10, 20, … The commands go and hide with the area (the
 * palette and "Novo" leave them out); what an area holds still opens from a link or a search.
 */
const APP_AREAS: readonly AppArea[] = [
  {
    id: 'home',
    group: 'today',
    order: 10,
    label: strings.nav.home,
    icon: House,
    route: { name: 'home' },
    commands: [],
  },
  {
    id: 'tasks',
    group: 'today',
    order: 20,
    label: strings.nav.tasks,
    icon: ListChecks,
    route: { name: 'tasks', view: null },
    commands: ['nav.tasks', 'tasks.capture'],
  },
  {
    id: 'review',
    group: 'today',
    order: 30,
    label: strings.nav.review,
    icon: Repeat,
    route: { name: 'review', start: false },
    commands: ['nav.review', 'review.start'],
  },
  {
    id: 'notes',
    group: 'library',
    order: 10,
    label: strings.nav.notes,
    icon: NotebookPen,
    route: { name: 'notes', resume: true },
    // The tree's own commands go with it; those of an open note stay (a note still opens from a
    // link or a search), and so does the trash, which holds what every area moves there.
    commands: [
      'nav.notes',
      'notes.new',
      'notes.daily',
      'drawings.new',
      'files.new-folder',
      'files.view',
    ],
  },
  {
    id: 'courses',
    group: 'library',
    order: 20,
    label: strings.nav.courses,
    icon: GraduationCap,
    route: { name: 'courses' },
    commands: ['nav.courses', 'courses.new', 'courses.import'],
  },
  {
    id: 'tracks',
    group: 'library',
    order: 30,
    label: strings.nav.tracks,
    icon: RouteIcon,
    route: { name: 'tracks' },
    commands: ['nav.tracks', 'tracks.new', 'tracks.import', 'tracks.newCategory'],
  },
  {
    id: 'decks',
    group: 'library',
    order: 40,
    label: strings.nav.decks,
    icon: GalleryVerticalEnd,
    route: { name: 'decks', category: 'flashcards' },
    commands: ['nav.decks', 'decks.new', 'decks.newCategory'],
  },
  {
    id: 'problems',
    group: 'practice',
    order: 10,
    label: strings.nav.problems,
    icon: Braces,
    route: { name: 'problems' },
    commands: ['nav.problems', 'problems.new'],
  },
  {
    id: 'questions',
    group: 'practice',
    order: 20,
    label: strings.nav.questions,
    icon: ClipboardCheck,
    route: { name: 'questions' },
    commands: [
      'nav.questions',
      'questions.new',
      'questions.newTopic',
      'questions.import',
      'questions.generate',
    ],
  },
  {
    id: 'blog',
    group: 'writing',
    order: 10,
    label: strings.nav.blog,
    icon: Newspaper,
    route: { name: 'blog', label: null, month: null, page: 1 },
    commands: ['nav.blog', 'blog.newPost'],
  },
]

const APP_AREA_BY_ID: ReadonlyMap<string, AppArea> = new Map(
  APP_AREAS.map((area) => [area.id, area]),
)

/** The areas of the app itself: its own areas, Configurações and Perfil. */
export const CORE_AREAS: readonly (AppAreaId | 'settings' | 'profile')[] = [
  ...APP_AREAS.map((area) => area.id),
  'settings',
  'profile',
]

/** The areas in use and what is made of them, kept for as long as the registry is in use. */
interface Joined {
  areas: ReadonlyMap<AreaId, Area>
  groups: readonly NavGroup[]
  /** The default layout, made when first asked for. */
  layout?: NavLayout
}

/** One per registry: an install or an undo replaces the registry, and with it this. */
const joined = new WeakMap<ModuleRegistry, Joined>()

function isGroupId(id: string): id is NavGroupId {
  return (NAV_GROUP_IDS as readonly string[]).includes(id)
}

function byOrder(a: Area, b: Area): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.app !== b.app) return a.app ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The app's areas and those of the modules in use, and the default groups they make. */
function current(): Joined {
  const registry = getModules()
  const kept = joined.get(registry)
  if (kept !== undefined) return kept
  const all: Area[] = APP_AREAS.map((area) => ({
    id: area.id,
    group: area.group,
    order: area.order,
    label: area.label,
    icon: area.icon,
    commands: area.commands,
    app: true,
  }))
  for (const definition of registry.modules) {
    if (definition.nav === undefined) continue
    all.push({
      id: definition.id,
      group: definition.nav.group,
      order: definition.nav.order,
      label: definition.label,
      icon: definition.nav.icon,
      commands: registry.commands
        .filter((entry) => entry.module === definition && entry.command.area === true)
        .map((entry) => entry.command.id),
      app: false,
    })
  }
  const groups = NAV_GROUP_IDS.map((id): NavGroup => ({
    id,
    label: strings.nav.groups[id],
    items: all
      .filter((area) => area.group === id)
      .sort(byOrder)
      .map((area) => area.id),
  }))
  const made: Joined = { areas: new Map(all.map((area) => [area.id, area])), groups }
  joined.set(registry, made)
  return made
}

/**
 * The groups as the app ships them: the app's areas at 10, 20, … in each, and each module with
 * `nav` at the order it declares (a tie: the app's area first, then by id). The first area (Início)
 * is always first.
 */
export function navGroups(): readonly NavGroup[] {
  return current().groups
}

/** Where an area goes when chosen; 'settings' too (Configurações at its first section). */
export function areaRoute(id: AreaId): Route {
  if (id === 'settings') return { name: 'settings', section: 'aparencia' }
  return APP_AREA_BY_ID.get(id)?.route ?? routeOfPlace({ name: 'module', module: id })
}

/** The area a route belongs to: one of the app's, a module's, 'settings' or 'profile'. */
export type RouteArea = AreaId

/**
 * The area a route belongs to: a problem to Problemas, a course to Cursos, a track to Trilhas; a
 * note, a file or a drawing to Notas, unless it lives in a course, a problem or a track, which it
 * then belongs to (a lesson knows its course); a module's place to the module.
 */
export function areaOf(route: Route): RouteArea {
  switch (route.name) {
    case 'module':
      return route.module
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

/** The name of an area; a module's is its label, even without a place in the navigation. */
export function areaLabel(id: RouteArea): string {
  if (id === 'settings') return strings.nav.settings
  if (id === 'profile') return strings.nav.profile
  return current().areas.get(id)?.label ?? getModules().byId(id)?.label ?? id
}

/** The icon of an area, wherever the areas are shown; 'settings' too. */
export function areaIcon(id: AreaId): ModuleIcon {
  if (id === 'settings') return Settings
  return current().areas.get(id)?.icon ?? Puzzle
}

/** The palette's commands of an area: hidden with it, from the palette and from "Novo". */
export function areaCommands(id: AreaId): readonly string[] {
  return current().areas.get(id)?.commands ?? []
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
export const PINNED_DESTINATION: AppAreaId = 'home'

/** The navigation as the person arranged it. */
export interface NavLayout {
  /** Every divider and area in order, hidden ones marked: what "Áreas do app" lists and saves. */
  entries: readonly NavigationEntry[]
  /** The groups to show, with their shown areas only; a group with none is left out. */
  groups: readonly NavGroup[]
  hidden: ReadonlySet<AreaId>
}

/**
 * The layout from the list kept in the vault's settings (null: none chosen, the default), over the
 * areas in use: an area the list names that is not one (a module not installed) is left out here and
 * kept in the vault's list when it is written (see writeNavigation).
 */
export function navLayoutOf(stored: readonly NavigationEntry[] | null): NavLayout {
  const { areas, groups: defaults } = current()
  const labels = new Map(defaults.map((group) => [group.id, group.label]))
  const arranged = arrangeNavigation(stored, defaults)
  const hidden = new Set<AreaId>()
  const groups: NavGroup[] = []
  for (const group of arranged) {
    if (!isGroupId(group.id)) continue
    const label = labels.get(group.id) ?? ''
    const items: AreaId[] = []
    for (const area of group.areas) {
      if (!areas.has(area.id)) continue
      if (area.hidden && isHideable(area.id)) hidden.add(area.id)
      else items.push(area.id)
    }
    if (items.length > 0) groups.push({ id: group.id, label, items })
  }
  return { entries: flattenNavigation(arranged), groups, hidden }
}

/** The layout when the vault chose none: the same object until the modules in use change. */
export function defaultNavLayout(): NavLayout {
  const made = current()
  made.layout ??= navLayoutOf(null)
  return made.layout
}

export function isHideable(name: AreaId): boolean {
  return name !== PINNED_DESTINATION
}

function withHidden(layout: NavLayout, name: AreaId, hidden: boolean): NavigationEntry[] {
  return layout.entries.map((entry) =>
    'area' in entry && entry.area === name
      ? hidden && isHideable(name)
        ? { area: name, hidden: true }
        : { area: name }
      : entry,
  )
}

/** The list with `name` hidden (Início never is). */
export function hideArea(layout: NavLayout, name: AreaId): NavigationEntry[] {
  return withHidden(layout, name, true)
}

/** The list with `name` shown again, where it was. */
export function showArea(layout: NavLayout, name: AreaId): NavigationEntry[] {
  return withHidden(layout, name, false)
}

/** Hiding an area from the navigation, and opening "Áreas do app" in Configurações. */
export interface AreaActions {
  hide: (name: AreaId) => void
  organize: () => void
}

/** The ids of the commands of every hidden area. */
export function hiddenCommands(layout: NavLayout): ReadonlySet<string> {
  return new Set([...layout.hidden].flatMap((name) => areaCommands(name)))
}

/** The hidden area a route belongs to; null when its area is shown (or is not one that hides). */
export function hiddenAreaOf(layout: NavLayout, route: Route): AreaId | null {
  const area = areaOf(route)
  if (area === 'settings' || area === 'profile') return null
  return layout.hidden.has(area) ? area : null
}
