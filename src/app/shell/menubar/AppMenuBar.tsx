import { useCallback, useMemo, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { MenuBar } from '@/ui/MenuBar'
import { useToday } from '@/features/tasks'
import { useLogVersion } from '@/app/events-host'
import { useFilesHost } from '@/app/files-host'
import { navigate, type Route } from '@/app/router'
import { strings } from '@/app/strings'
import { areaIcon, type AreaActions, type NavLayout } from '@/app/shell/nav-model'
import type { NavCounts } from '@/app/shell/NavList'
import { useMenuData } from './data'
import { buildMenus } from './menus'
import { useModuleMenuData, useModuleMenus } from './module-menus'

/** The icon of each area the bar shows, and of Configurações. */
function iconsOf(layout: NavLayout): Readonly<Record<string, ReactNode>> {
  const names = [...layout.groups.flatMap((group) => group.items), 'settings']
  return Object.fromEntries(
    names.map((name) => {
      const Icon = areaIcon(name)
      return [name, <Icon key={name} aria-hidden="true" />]
    }),
  )
}

export interface AppMenuBarProps {
  route: Route
  counts: NavCounts
  /** The areas' order, groups and hidden ones. */
  layout: NavLayout
  /** What a right click on a top item offers. */
  areaActions: AreaActions
  /** Makes sure the sidebar is shown (a folder of "Minhas notas" is shown in it). */
  showSidebar: () => void
}

/** The menu bar across the top, on a device that chose it over the sidebar. */
export function AppMenuBar({ route, counts, layout, areaActions, showSidebar }: AppMenuBarProps) {
  const logVersion = useLogVersion()
  const data = useMenuData(logVersion)
  const today = useToday()
  const { actions } = useFilesHost()

  const revealFolder = useCallback(
    (path: VaultPath) => {
      navigate({ name: 'notes', resume: false })
      showSidebar()
      // The tree is in the sidebar, which the notes area shows: once it is on screen, the folder
      // opens there and takes the keyboard.
      requestAnimationFrame(() => {
        actions.request({ type: 'reveal', path, open: true })
      })
    },
    [actions, showSidebar],
  )

  const icons = useMemo(() => iconsOf(layout), [layout])
  const moduleMenus = useModuleMenus(layout)
  const moduleMenuData = useModuleMenuData(moduleMenus, logVersion)
  const menus = useMemo(
    () =>
      buildMenus(data, {
        route,
        today,
        counts,
        icons,
        layout,
        areaActions,
        moduleMenus,
        moduleMenuData,
        go: (next) => {
          navigate(next)
        },
        openDaily: () => {
          void actions.openDaily()
        },
        revealFolder,
      }),
    [
      actions,
      areaActions,
      counts,
      data,
      icons,
      layout,
      moduleMenuData,
      moduleMenus,
      revealFolder,
      route,
      today,
    ],
  )

  return (
    <MenuBar
      label={strings.menubar.label}
      menus={menus}
      more={strings.menubar.more}
      className="app-menubar"
    />
  )
}
