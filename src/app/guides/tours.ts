import { getModules } from '@/kernel'
import type { Route } from '@/app/router'
import {
  NAV_GROUPS,
  areaOf,
  destinationLabel,
  isModuleArea,
  type Destination,
  type ModuleAreaId,
} from '@/app/shell/nav-model'
import { guidesStrings, type StepText } from './strings'

// Each area's guide: its steps, in order, each pointing at a part of the screen marked with
// `data-tour="<target>"`. A step without a target is a balloon in the middle of the screen. A step
// marked optional is left out when its part is not on screen (the filters of an empty list); any
// other step whose part is missing (the tree of notes, folded into the phone's menu) is shown in
// the middle instead.

/** The app's areas, plus the course screen (topics beside a lesson), which has its own guide. */
type CoreTourId = Destination | 'settings' | 'profile' | 'course'

/** A guide: one of the app's, or a module's (its id, the steps it declares). */
export type TourId = CoreTourId | ModuleAreaId

export interface TourStep extends StepText {
  /** The `data-tour` value of the part it points at; null for a balloon in the middle. */
  target: string | null
  /** Left out when its part is not on screen. */
  optional?: boolean
}

export interface Tour {
  id: TourId
  /** The area's name, for the balloon's label. */
  area: string
  steps: readonly TourStep[]
}

type Targets = readonly (string | null | { target: string; optional: true })[]

/** Where each step of each tour points, in the order of its texts in guidesStrings.tours. */
const TARGETS: Record<CoreTourId, Targets> = {
  home: [
    'home-greeting',
    { target: 'home-study', optional: true },
    'home-today',
    'nav',
    'new',
    'help',
  ],
  tasks: ['tasks-list', 'tasks-views', 'tasks-capture', null],
  review: ['review-counts', 'review-start', null, null],
  notes: [
    'notes-tree',
    { target: 'notes-new', optional: true },
    { target: 'notes-list', optional: true },
    null,
    { target: 'notes-more', optional: true },
  ],
  courses: ['courses-list', 'courses-new', 'courses-more', null],
  course: [
    'course-topics',
    'course-topics-toggle',
    { target: 'course-mode', optional: true },
    { target: 'course-steps', optional: true },
  ],
  tracks: ['tracks-list', 'tracks-new', 'tracks-more', null],
  decks: ['decks-library', 'decks-new', 'decks-search', 'decks-more', null],
  readings: ['readings-shelves', 'readings-new', null],
  problems: [
    'problems-list',
    'problems-new',
    { target: 'problems-filters', optional: true },
    { target: 'problems-more', optional: true },
    null,
  ],
  questions: [
    'questions-tree',
    'questions-practice',
    { target: 'questions-more', optional: true },
    null,
  ],
  blog: ['blog-new', 'blog-posts', 'blog-sidebar', 'blog-more'],
  settings: [
    'settings-tabs',
    'settings-tab-aparencia',
    'settings-tab-acessibilidade',
    'settings-tab-musica',
    'settings-tab-dados',
  ],
  profile: ['profile-head', 'profile-banner', 'profile-edit', 'profile-goals', 'profile-grid'],
}

/** The app's own guides. */
export const TOUR_IDS = Object.keys(TARGETS) as CoreTourId[]

function isModuleTour(id: TourId): id is ModuleAreaId {
  return id !== 'course' && isModuleArea(id)
}

export function isTourId(value: string): value is CoreTourId {
  return (TOUR_IDS as string[]).includes(value)
}

/** What "Novo" makes, by the area it belongs to, in the order Início's guide names them. */
const NEW_THINGS: readonly (readonly [string, Destination])[] = [
  ['uma nota', 'notes'],
  ['uma tarefa', 'tasks'],
  ['um desenho', 'notes'],
  ['um curso', 'courses'],
  ['um pacote de flashcards', 'decks'],
]

/** Início's steps on the navigation and on "Novo" name only the areas shown. */
function homeText(target: string | null, text: StepText, hidden: ReadonlySet<string>): StepText {
  if (target === 'nav') {
    const names = NAV_GROUPS.flatMap((group) => group.items)
      .filter((area) => area !== 'home' && !hidden.has(area))
      .map((area) => destinationLabel(area))
    return { ...text, text: guidesStrings.homeAreas(names) }
  }
  if (target === 'new') {
    const things = NEW_THINGS.filter(([, area]) => !hidden.has(area)).map(([thing]) => thing)
    return { ...text, text: guidesStrings.homeNew(things) }
  }
  return text
}

const NO_AREAS: ReadonlySet<string> = new Set()

/**
 * An area's guide, its texts and its targets together. `hidden`: the areas hidden from the
 * navigation, which Início's guide does not name.
 */
export function tourOf(id: TourId, hidden: ReadonlySet<string> = NO_AREAS): Tour {
  if (isModuleTour(id)) {
    // A module's guide as it declares it; a module without one has a guide with nothing to show.
    const definition = getModules().byId(id)
    return { id, area: definition?.label ?? id, steps: definition?.tour?.steps ?? [] }
  }
  const texts = guidesStrings.tours[id]
  const targets = TARGETS[id]
  const steps = texts.map((given, index): TourStep => {
    const target = targets[index] ?? null
    const name = target === null || typeof target === 'string' ? target : target.target
    const text = id === 'home' ? homeText(name, given, hidden) : given
    if (target === null || typeof target === 'string') return { ...text, target }
    return { ...text, target: target.target, optional: true }
  })
  return { id, area: id === 'course' ? guidesStrings.courseArea : destinationLabel(id), steps }
}

/**
 * The guide of what a route shows: the course screen's own, else its area's (a lesson opened
 * for editing is Cursos', a note's is Notas').
 */
export function tourIdFor(route: Route): TourId {
  return route.name === 'course' ? 'course' : areaOf(route)
}

/**
 * The area whose guide may start by itself on this route: only an area's own main screen (the
 * list of courses, not a lesson's note; the course screen, which has its own; Revisão before a
 * session, not in one). Null elsewhere: a guide
 * of the list over a lesson would point at parts that are not there.
 */
export function startingArea(route: Route): TourId | null {
  switch (route.name) {
    case 'module': {
      // A module's guide, where its location says (by default, at its empty path). A module that
      // was an area of the app keeps the app's guide until it declares its own (B1, T9).
      const definition = getModules().byId(route.module)
      const location = definition?.route?.location
      const guided = definition?.tour !== undefined || isTourId(route.module)
      if (!guided || location === undefined) return null
      const here = location.startsTour?.(location.parse(route.path, route.query))
      return (here ?? route.path.length === 0) ? (route.module as ModuleAreaId) : null
    }
    case 'home':
    case 'tasks':
    case 'courses':
    case 'tracks':
    case 'decks':
    case 'readings':
    case 'problems':
    case 'settings':
    case 'profile':
      return route.name
    case 'review':
      return route.start ? null : 'review'
    case 'notes':
      return 'notes'
    case 'note':
      // A note of the person's own, not a lesson, a statement or a post.
      return areaOf(route) === 'notes' ? 'notes' : null
    case 'blog':
      return 'blog'
    case 'questions':
      // The bank, not one topic's page.
      return route.topic === undefined ? 'questions' : null
    case 'course':
      return 'course'
    default:
      return null
  }
}
