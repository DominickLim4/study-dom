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
import { useId, useRef, type MouseEvent, type ReactNode } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  openContextMenuFromKeyboard,
} from '@/ui/ContextMenu'
import { tookFocus } from '@/ui/ContextMenu'
import { useLayoutShift } from '@/ui/motion'
import { routeHref, type Route } from '@/app/router'
import { strings } from '@/app/strings'
import {
  NAV_GROUPS,
  areaOf,
  countLabel,
  destinationLabel,
  destinationRoute,
  isHideable,
  shownCount,
  type AreaActions,
  type Counted,
  type Destination,
  type NavGroup,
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
  /** The groups to show, as the person arranged them; the default ones when absent. */
  groups?: readonly NavGroup[]
  /** What a right click on a destination offers (hide it, organize the areas); none without it. */
  areaActions?: AreaActions
  /** Quiet numbers beside the destinations that wait for something today. */
  counts?: NavCounts
  /** Called after a destination is chosen (the phone menu closes itself). */
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void
  /** Shown between the destinations and the utilities at the bottom (the file tree). */
  between?: ReactNode
  /** The way to the profile, at the bottom beside Configurações. */
  profile?: ReactNode
}

/**
 * A destination with its right-click menu (also Shift+F10 or the menu key on it): "Ocultar <área>"
 * where the area may hide, and "Organizar áreas…". Hiding takes the row away: the keyboard moves
 * to the next destination (or the one before).
 */
function AreaMenu({
  name,
  actions,
  children,
}: {
  name: Destination | 'settings'
  actions: AreaActions
  children: ReactNode
}) {
  const row = useRef<HTMLLIElement>(null)
  const neighbour = useRef<HTMLElement | null>(null)
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) return
        const links = [
          ...(row.current
            ?.closest('.app-nav-groups')
            ?.querySelectorAll<HTMLElement>('.app-nav-item') ?? []),
        ]
        const at = links.findIndex((link) => row.current?.contains(link) === true)
        neighbour.current = links[at + 1] ?? links[at - 1] ?? null
      }}
    >
      <ContextMenuTrigger asChild>
        <li ref={row}>{children}</li>
      </ContextMenuTrigger>
      <ContextMenuContent
        label={destinationLabel(name)}
        onCloseAutoFocus={(event) => {
          // What an action gave the keyboard to (the section "Organizar áreas…" opens) keeps it.
          if (tookFocus()) {
            event.preventDefault()
            return
          }
          if (row.current?.isConnected === true) return
          event.preventDefault()
          neighbour.current?.focus()
        }}
      >
        {name !== 'settings' && isHideable(name) ? (
          <ContextMenuItem
            onSelect={() => {
              actions.hide(name)
            }}
          >
            {strings.nav.hide(destinationLabel(name))}
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onSelect={actions.organize}>{strings.nav.organize}</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function NavItem({
  name,
  current,
  count,
  onNavigate,
  areaActions,
}: {
  name: Destination | 'settings'
  current: Route
  count: number | null
  onNavigate: NavListProps['onNavigate']
  areaActions: AreaActions | undefined
}) {
  const Icon = navIcons[name]
  const label = destinationLabel(name)
  const counted = count !== null && (name === 'tasks' || name === 'review') ? { name, count } : null
  const link = (
    <a
      href={routeHref(destinationRoute(name))}
      className="app-nav-item"
      data-area={name}
      data-motion-key={name}
      aria-current={areaOf(current) === name ? 'page' : undefined}
      onClick={onNavigate}
      onKeyDown={areaActions === undefined ? undefined : openContextMenuFromKeyboard}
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
  )
  return areaActions === undefined ? (
    <li>{link}</li>
  ) : (
    <AreaMenu name={name} actions={areaActions}>
      {link}
    </AreaMenu>
  )
}

/**
 * The destinations in labelled groups (Hoje, Biblioteca, Prática), then what goes between (the
 * file tree), and the profile and Configurações apart at the bottom.
 */
export function NavList({
  current,
  groups = NAV_GROUPS,
  areaActions,
  counts = {},
  onNavigate,
  between,
  profile,
}: NavListProps) {
  const id = useId()
  const destinations = useRef<HTMLDivElement>(null)
  // Areas that change places (moved, shown again) slide there; a group that comes back fades in.
  useLayoutShift(
    destinations,
    groups.flatMap((group) => [`group:${group.id}`, ...group.items]),
  )
  return (
    <div className="app-nav-groups">
      <div className="app-nav-destinations" ref={destinations}>
        {groups.map((group) => (
          <div key={group.id} className="app-nav-group">
            <p
              id={`${id}-${group.id}`}
              className="app-nav-group-label"
              data-motion-key={`group:${group.id}`}
            >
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
                  areaActions={areaActions}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {between}
      <ul className="app-nav-list app-nav-utilities">
        {profile === undefined ? null : <li>{profile}</li>}
        <NavItem
          name="settings"
          current={current}
          count={null}
          onNavigate={onNavigate}
          areaActions={areaActions}
        />
      </ul>
    </div>
  )
}

/** The name of the area a route belongs to, for the phone's top bar and the panes' titles. */
export function routeLabel(route: Route): string {
  return destinationLabel(areaOf(route))
}
