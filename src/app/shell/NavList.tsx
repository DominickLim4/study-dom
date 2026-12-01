import { House, Settings, type LucideIcon } from 'lucide-react'
import type { MouseEvent } from 'react'
import { routeHref, type Route } from '@/app/router'
import { strings } from '@/app/strings'

const destinations = [
  { name: 'home', label: strings.nav.home, icon: House, route: { name: 'home' } },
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

/** Phase 0 has two destinations: Início at the top, Configurações with the utilities at the bottom. */
export function NavList({ current, onNavigate }: NavListProps) {
  return (
    <div className="app-nav-groups">
      {[destinations.slice(0, 1), destinations.slice(1)].map((group, index) => (
        <ul key={index} className="app-nav-list">
          {group.map(({ name, label, icon: Icon, route }) => (
            <li key={name}>
              <a
                href={routeHref(route)}
                className="app-nav-item"
                aria-current={current.name === name ? 'page' : undefined}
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

export function routeLabel(route: Route): string {
  return route.name === 'home' ? strings.nav.home : strings.nav.settings
}
