import type { Route } from '@/app/router'
import { strings } from '@/app/strings'

// The sidebar's destinations, grouped in the order a study day goes: what is due now (Hoje), what
// one studies from (Biblioteca), what one practises (Prática), then what one writes about it
// (Escrita); Configurações apart, at the bottom.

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

export interface NavGroup {
  id: 'today' | 'library' | 'practice' | 'writing'
  label: string
  items: readonly Destination[]
}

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
      return { name: 'readings' }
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

/**
 * The sidebar destination a route belongs to: a problem to Problemas, a course to Cursos, a track
 * to Trilhas; a note, a file or a drawing to Notas, unless it lives in a course, a problem or a
 * track, which it then belongs to (a lesson knows its course).
 */
export function areaOf(route: Route): Destination | 'settings' | 'profile' {
  switch (route.name) {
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

export function destinationLabel(name: Destination | 'settings' | 'profile'): string {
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
