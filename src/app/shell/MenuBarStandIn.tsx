import '@/ui/menubar.css'
import { routeHref, type Route } from '@/app/router'
import { strings } from '@/app/strings'
import { areaLabel, areaOf, areaRoute, defaultNavLayout, type NavLayout } from './nav-model'

/**
 * The menu bar's destinations as plain links, drawn like its top items: shown while the bar's own
 * code loads, and in its place if it cannot load (offline before it was ever fetched).
 */
export function MenuBarStandIn({
  route,
  layout = defaultNavLayout(),
}: {
  route: Route
  /** The areas as the person arranged them (the menu bar's own props, which it stands in for). */
  layout?: NavLayout
}) {
  const area = areaOf(route)
  const names = [...layout.groups.flatMap((group) => group.items), 'settings' as const]
  return (
    <nav className="ui-menubar app-menubar" aria-label={strings.menubar.label}>
      {names.map((name) => (
        <a
          key={name}
          href={routeHref(areaRoute(name))}
          className="ui-menubar-trigger"
          data-end={name === 'settings' ? '' : undefined}
          aria-current={area === name ? 'page' : undefined}
        >
          <span className="ui-menu-label">{areaLabel(name)}</span>
        </a>
      ))}
    </nav>
  )
}
