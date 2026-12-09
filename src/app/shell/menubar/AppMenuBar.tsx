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
} from 'lucide-react'
import { useCallback, useMemo, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { MenuBar } from '@/ui/MenuBar'
import { useToday } from '@/features/tasks'
import { useLogVersion } from '@/app/events-host'
import { useFilesHost } from '@/app/files-host'
import { navigate, type Route } from '@/app/router'
import { strings } from '@/app/strings'
import type { AreaActions, Destination, NavLayout } from '@/app/shell/nav-model'
import type { NavCounts } from '@/app/shell/NavList'
import { useMenuData } from './data'
import { buildMenus } from './menus'

const icons: Readonly<Record<Destination | 'settings', ReactNode>> = {
  home: <House aria-hidden="true" />,
  tasks: <ListChecks aria-hidden="true" />,
  review: <Repeat aria-hidden="true" />,
  notes: <NotebookPen aria-hidden="true" />,
  courses: <GraduationCap aria-hidden="true" />,
  tracks: <RouteIcon aria-hidden="true" />,
  decks: <GalleryVerticalEnd aria-hidden="true" />,
  readings: <BookMarked aria-hidden="true" />,
  problems: <Braces aria-hidden="true" />,
  questions: <ClipboardCheck aria-hidden="true" />,
  blog: <Newspaper aria-hidden="true" />,
  settings: <Settings aria-hidden="true" />,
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
  const data = useMenuData(useLogVersion())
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

  const menus = useMemo(
    () =>
      buildMenus(data, {
        route,
        today,
        counts,
        icons,
        layout,
        areaActions,
        go: (next) => {
          navigate(next)
        },
        openDaily: () => {
          void actions.openDaily()
        },
        revealFolder,
      }),
    [actions, areaActions, counts, data, layout, revealFolder, route, today],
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
