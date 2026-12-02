import {
  Braces,
  GraduationCap,
  House,
  ListChecks,
  NotebookPen,
  Repeat,
  Route as RouteIcon,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { routeHref, type Route } from '@/app/router'
import { strings } from '@/app/strings'

const destinations = [
  { name: 'home', label: strings.nav.home, icon: House, route: { name: 'home' } },
  {
    name: 'tasks',
    label: strings.nav.tasks,
    icon: ListChecks,
    route: { name: 'tasks', view: null },
  },
  {
    name: 'notes',
    label: strings.nav.notes,
    icon: NotebookPen,
    route: { name: 'notes', resume: true },
  },
  {
    name: 'problems',
    label: strings.nav.problems,
    icon: Braces,
    route: { name: 'problems' },
  },
  {
    name: 'courses',
    label: strings.nav.courses,
    icon: GraduationCap,
    route: { name: 'courses' },
  },
  {
    name: 'tracks',
    label: strings.nav.tracks,
    icon: RouteIcon,
    route: { name: 'tracks' },
  },
  {
    name: 'review',
    label: strings.nav.review,
    icon: Repeat,
    route: { name: 'review', start: false },
  },
  {
    name: 'settings',
    label: strings.nav.settings,
    icon: Settings,
    route: { name: 'settings', section: 'aparencia' },
  },
] as const satisfies readonly {
  name: Route['name']
  label: string
  icon: LucideIcon
  route: Route
}[]

export interface NavListProps {
  current: Route
  /** Called after a destination is chosen (the phone menu closes itself). */
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void
  /** Shown between the destinations and the utilities at the bottom (the file tree). */
  between?: ReactNode
}

/** Início, Tarefas, Notas, Problemas, Cursos, Trilhas and Revisão at the top, Configurações with the utilities at the bottom. */
export function NavList({ current, onNavigate, between }: NavListProps) {
  const list = (group: readonly (typeof destinations)[number][]) => (
    <ul className="app-nav-list">
      {group.map(({ name, label, icon: Icon, route }) => (
        <li key={name}>
          <a
            href={routeHref(route)}
            className="app-nav-item"
            aria-current={areaOf(current) === name ? 'page' : undefined}
            onClick={onNavigate}
          >
            <Icon aria-hidden="true" />
            {label}
          </a>
        </li>
      ))}
    </ul>
  )
  return (
    <div className="app-nav-groups">
      {list(destinations.slice(0, 7))}
      {between}
      {list(destinations.slice(7))}
    </div>
  )
}

/** The sidebar destination a route belongs to. */
function areaOf(route: Route): Route['name'] {
  if (route.name === 'problem') return 'problems'
  if (route.name === 'course') return 'courses'
  if (route.name === 'track') return 'tracks'
  return route.name === 'note' ||
    route.name === 'trash' ||
    route.name === 'file' ||
    route.name === 'drawing'
    ? 'notes'
    : route.name
}

export function routeLabel(route: Route): string {
  switch (areaOf(route)) {
    case 'home':
      return strings.nav.home
    case 'notes':
      return strings.nav.notes
    case 'tasks':
      return strings.nav.tasks
    case 'problems':
      return strings.nav.problems
    case 'courses':
      return strings.nav.courses
    case 'review':
      return strings.nav.review
    case 'tracks':
      return strings.nav.tracks
    default:
      return strings.nav.settings
  }
}
