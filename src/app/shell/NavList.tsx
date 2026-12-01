import { House, NotebookPen, Settings, type LucideIcon } from 'lucide-react'
import type { MouseEvent } from 'react'
import { routeHref, type Route } from '@/app/router'
import { strings } from '@/app/strings'

const destinations = [
  { name: 'home', label: strings.nav.home, icon: House, route: { name: 'home' } },
  {
    name: 'notes',
    label: strings.nav.notes,
    icon: NotebookPen,
    route: { name: 'notes', resume: true },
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
}

/** Início and Notas at the top, Configurações with the utilities at the bottom. */
export function NavList({ current, onNavigate }: NavListProps) {
  return (
    <div className="app-nav-groups">
      {[destinations.slice(0, 2), destinations.slice(2)].map((group, index) => (
        <ul key={index} className="app-nav-list">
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
      ))}
    </div>
  )
}

/** The sidebar destination a route belongs to. */
function areaOf(route: Route): Route['name'] {
  return route.name === 'note' ? 'notes' : route.name
}

export function routeLabel(route: Route): string {
  switch (areaOf(route)) {
    case 'home':
      return strings.nav.home
    case 'notes':
      return strings.nav.notes
    default:
      return strings.nav.settings
  }
}
