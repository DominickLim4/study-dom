import {
  BookMarked,
  Braces,
  ClipboardCheck,
  GalleryVerticalEnd,
  GraduationCap,
  House,
  ListChecks,
  NotebookPen,
  Newspaper,
  Repeat,
  Route as RouteIcon,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import { useId, type MouseEvent, type ReactNode } from 'react'
import { routeHref, type Route } from '@/app/router'
import {
  NAV_GROUPS,
  areaOf,
  countLabel,
  destinationLabel,
  destinationRoute,
  shownCount,
  type Counted,
  type Destination,
} from './nav-model'

/** The icon of each destination, wherever the destinations are shown. */
export const navIcons: Readonly<Record<Destination | 'settings', LucideIcon>> = {
  home: House,
  tasks: ListChecks,
  review: Repeat,
  notes: NotebookPen,
  courses: GraduationCap,
  tracks: RouteIcon,
  decks: GalleryVerticalEnd,
  readings: BookMarked,
  problems: Braces,
  questions: ClipboardCheck,
  blog: Newspaper,
  settings: Settings,
}

export type NavCounts = Partial<Record<Counted, number | null>>

export interface NavListProps {
  current: Route
  /** Quiet numbers beside the destinations that wait for something today. */
  counts?: NavCounts
  /** Called after a destination is chosen (the phone menu closes itself). */
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void
  /** Shown between the destinations and the utilities at the bottom (the file tree). */
  between?: ReactNode
  /** The way to the profile, at the bottom beside Configurações. */
  profile?: ReactNode
}

function NavItem({
  name,
  current,
  count,
  onNavigate,
}: {
  name: Destination | 'settings'
  current: Route
  count: number | null
  onNavigate: NavListProps['onNavigate']
}) {
  const Icon = navIcons[name]
  const label = destinationLabel(name)
  const counted = count !== null && (name === 'tasks' || name === 'review') ? { name, count } : null
  return (
    <li>
      <a
        href={routeHref(destinationRoute(name))}
        className="app-nav-item"
        aria-current={areaOf(current) === name ? 'page' : undefined}
        onClick={onNavigate}
      >
        <Icon aria-hidden="true" />
        {/* With a count the name is one phrase ("Revisão, 2 revisões para hoje"): composed from
            the label and the number's own spans, a browser puts a space before the comma. */}
        <span className="app-nav-label" aria-hidden={counted === null ? undefined : true}>
          {label}
        </span>
        {counted === null ? null : (
          <>
            <span className="app-nav-count" aria-hidden="true">
              {counted.count.toLocaleString('pt-BR')}
            </span>
            <span className="ui-visually-hidden">
              {label}
              {countLabel(counted.name, counted.count)}
            </span>
          </>
        )}
      </a>
    </li>
  )
}

/**
 * The destinations in labelled groups (Hoje, Biblioteca, Prática), then what goes between (the
 * file tree), and the profile and Configurações apart at the bottom.
 */
export function NavList({ current, counts = {}, onNavigate, between, profile }: NavListProps) {
  const id = useId()
  return (
    <div className="app-nav-groups">
      <div className="app-nav-destinations">
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className="app-nav-group">
            <p id={`${id}-${group.id}`} className="app-nav-group-label">
              {group.label}
            </p>
            <ul className="app-nav-list" aria-labelledby={`${id}-${group.id}`}>
              {group.items.map((name) => (
                <NavItem
                  key={name}
                  name={name}
                  current={current}
                  count={name === 'tasks' || name === 'review' ? shownCount(counts[name]) : null}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {between}
      <ul className="app-nav-list app-nav-utilities">
        {profile === undefined ? null : <li>{profile}</li>}
        <NavItem name="settings" current={current} count={null} onNavigate={onNavigate} />
      </ul>
    </div>
  )
}

/** The name of the area a route belongs to, for the phone's top bar and the panes' titles. */
export function routeLabel(route: Route): string {
  return destinationLabel(areaOf(route))
}
