import { ListPlus, PanelLeft, Search } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { IconButton, Kbd } from '@/ui'
import { useSession } from '@/session'
import { CommandPalette } from '@/app/commands/CommandPalette'
import { registerCommands } from '@/app/commands/registry'
import { formatShortcut } from '@/app/commands/shortcuts'
import { useGlobalShortcuts } from '@/app/commands/useShortcuts'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import { useFileCommands, usePaletteNotes } from '@/app/files-host'
import { useNotesCommands } from '@/app/notes-host'
import { navigate, routeHref, useRoute, type Route } from '@/app/router'
import { RouteView } from '@/app/routes'
import { strings } from '@/app/strings'
import { useTasksHost } from '@/app/tasks-host'
import { useThemeController } from '@/app/theme/ThemeContext'
import { AnnouncementLine, useAnnounce } from './Announcer'
import { CaptureDialog } from './CaptureDialog'
import { MoveDialogHost } from '@/features/notes/files'
import { useFilesHost } from '@/app/files-host'
import { NavList, routeLabel } from './NavList'
import { PhoneMenu } from './PhoneMenu'
import { SidebarFiles } from './SidebarFiles'
import type { SidebarState } from './sidebar-state'
import './shell.css'

const SIDEBAR_MOTION_MS = 180
const PHONE_QUERY = '(max-width: 640px)'

function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}

type SidebarMotion = 'none' | 'collapsing' | 'expanding'

/** Collapses after the sidebar has faded out, and fades it in after it is back in the grid. */
function useSidebar(sidebar: SidebarState) {
  const collapsed = useSyncExternalStore(sidebar.subscribe, sidebar.getSnapshot)
  const [motion, setMotion] = useState<SidebarMotion>('none')
  const busy = useRef(false)

  const toggle = useCallback(() => {
    if (busy.current) return
    const reduce = prefersReducedMotion()
    if (!sidebar.getSnapshot()) {
      if (reduce) {
        void sidebar.setCollapsed(true)
        return
      }
      busy.current = true
      setMotion('collapsing')
      setTimeout(() => {
        void sidebar.setCollapsed(true)
        setMotion('none')
        busy.current = false
      }, SIDEBAR_MOTION_MS)
    } else {
      void sidebar.setCollapsed(false)
      if (reduce) return
      busy.current = true
      setMotion('expanding')
      setTimeout(() => {
        setMotion('none')
        busy.current = false
      }, SIDEBAR_MOTION_MS)
    }
  }, [sidebar])

  const state = collapsed ? 'collapsed' : motion === 'none' ? 'expanded' : motion
  return { collapsed, state, toggle }
}

/**
 * Which screen a route shows: Tarefas' views are one screen, so switching the view keeps focus on
 * the view switch and keeps the screen mounted.
 */
function screenOf(route: Route, href: string): string {
  return route.name === 'tasks' ? routeHref({ name: 'tasks', view: null }) : href
}

/** Moves focus to the new screen's title and restores each screen's scroll position. */
function useRouteFocus(href: string) {
  const heading = useRef<HTMLHeadingElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const previous = useRef(href)
  const positions = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    if (previous.current === href) return
    previous.current = href
    const element = scroller.current
    if (element !== null) element.scrollTop = positions.current.get(href) ?? 0
    heading.current?.focus({ preventScroll: true })
  }, [href])

  const rememberScroll = useCallback(
    (scrollTop: number) => {
      positions.current.set(href, scrollTop)
    },
    [href],
  )
  return { heading, scroller, rememberScroll }
}

export interface ShellProps {
  sidebar: SidebarState
  apple: boolean
}

/** The window: a tinted L-frame (sidebar and top bar) around the white sheet the screens live on. */
export function Shell({ sidebar, apple }: ShellProps) {
  const route = useRoute()
  const href = screenOf(route, routeHref(route))
  const theme = useThemeController()
  const session = useSession()
  const announce = useAnnounce()
  const { collapsed, state, toggle } = useSidebar(sidebar)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteOpener = useRef<HTMLElement | null>(null)
  const { heading, scroller, rememberScroll } = useRouteFocus(href)
  const sidebarId = useId()

  useEffect(
    () =>
      registerCommands([
        {
          id: 'palette.toggle',
          title: strings.palette.open,
          shortcut: 'Mod+K',
          hidden: true,
          run: () => {
            setPaletteOpen((open) => !open)
          },
        },
        {
          id: 'nav.home',
          title: strings.commands.goHome,
          group: strings.commands.groups.navigation,
          keywords: ['inicio', 'home'],
          run: () => {
            navigate({ name: 'home' })
          },
        },
        {
          id: 'nav.settings',
          title: strings.commands.goSettings,
          group: strings.commands.groups.navigation,
          shortcut: 'Mod+,',
          keywords: ['configuracoes', 'preferencias', 'settings'],
          run: () => {
            navigate({ name: 'settings', section: 'aparencia' })
          },
        },
        {
          id: 'theme.toggle',
          title: strings.commands.toggleTheme,
          group: strings.commands.groups.appearance,
          keywords: ['escuro', 'claro', 'dark', 'light'],
          run: () => theme.toggle(),
        },
        {
          id: 'sidebar.toggle',
          title: collapsed ? strings.commands.expandSidebar : strings.commands.collapseSidebar,
          group: strings.commands.groups.appearance,
          shortcut: 'Mod+B',
          keywords: ['barra lateral', 'sidebar'],
          run: toggle,
          when: () => !matchMedia(PHONE_QUERY).matches,
        },
        {
          id: 'vault.export',
          title: strings.commands.exportVault,
          group: strings.commands.groups.vault,
          keywords: ['backup', 'copia', 'zip', 'baixar'],
          run: async () => {
            const result = await session.exportArchive()
            if (result.ok) announce(strings.status.exported(result.fileName), 'positive')
            else announce(strings.status.exportFailed, 'negative')
          },
          when: () => {
            const snapshot = session.getSnapshot()
            return snapshot.state.status === 'ready' && snapshot.task === null
          },
        },
      ]),
    [announce, collapsed, session, theme, toggle],
  )
  useGlobalShortcuts(apple)
  useNotesCommands()
  const showSidebar = useCallback(() => {
    void sidebar.setCollapsed(false)
  }, [sidebar])
  useFileCommands({ showSidebar })
  const paletteNotes = usePaletteNotes()
  const { actions } = useFilesHost()
  const { setCaptureOpen } = useTasksHost()
  const captureButton = (className: string) => (
    <IconButton
      className={className}
      label={strings.shell.capture}
      icon={<ListPlus />}
      ground="frame"
      aria-haspopup="dialog"
      onClick={() => {
        setCaptureOpen(true)
      }}
    />
  )

  const sidebarLabel = collapsed ? strings.shell.expandSidebar : strings.shell.collapseSidebar
  const paletteShortcut = formatShortcut('Mod+K', apple)

  return (
    <div className="app-shell" data-sidebar={state}>
      <aside className="app-sidebar" id={sidebarId} inert={collapsed}>
        <div className="app-brand">
          <span className="app-brand-name">{strings.appName}</span>
        </div>
        <nav aria-label={strings.nav.label} className="app-nav">
          <NavList current={route} between={<SidebarFiles route={route} apple={apple} />} />
        </nav>
      </aside>

      <header className="app-topbar">
        <div className="app-topbar-start">
          <IconButton
            className="app-desktop-only"
            label={sidebarLabel}
            icon={<PanelLeft />}
            shortcut={formatShortcut('Mod+B', apple)}
            ground="frame"
            aria-expanded={!collapsed}
            aria-controls={sidebarId}
            onClick={toggle}
          />
          <span className="app-phone-only">
            <PhoneMenu route={route} apple={apple} />
          </span>
          {collapsed ? (
            <span className="app-brand-name app-desktop-only">{strings.appName}</span>
          ) : null}
          <p className="app-topbar-title app-phone-only">{routeLabel(route)}</p>
        </div>

        <button
          type="button"
          className="app-search app-desktop-only"
          aria-haspopup="dialog"
          aria-keyshortcuts={apple ? 'Meta+K' : 'Control+K'}
          onClick={(event) => {
            paletteOpener.current = event.currentTarget
            setPaletteOpen(true)
          }}
        >
          <Search aria-hidden="true" />
          <span className="app-search-hint">{strings.shell.searchHint}</span>
          <Kbd>{paletteShortcut}</Kbd>
        </button>

        <div className="app-topbar-end">
          <AnnouncementLine />
          {captureButton('app-capture-button')}
          <IconButton
            className="app-phone-only"
            label={strings.shell.search}
            icon={<Search />}
            ground="frame"
            aria-haspopup="dialog"
            onClick={(event) => {
              paletteOpener.current = event.currentTarget
              setPaletteOpen(true)
            }}
          />
        </div>
      </header>

      <main className="app-sheet" data-route={route.name}>
        <div
          ref={scroller}
          className="app-sheet-scroll"
          onScroll={(event) => {
            rememberScroll(event.currentTarget.scrollTop)
          }}
        >
          <ErrorBoundary key={href}>
            <RouteView route={route} headingRef={heading} apple={apple} />
          </ErrorBoundary>
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        apple={apple}
        openerRef={paletteOpener}
        notes={paletteNotes}
      />
      <MoveDialogHost actions={actions} />
      <CaptureDialog />
    </div>
  )
}
