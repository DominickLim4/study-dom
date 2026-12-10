import { PanelLeft, Search } from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react'
import { IconButton, Kbd } from '@/ui'
import { reducedMotion } from '@/ui/motion'
import { useSession } from '@/session'
import { CommandPalette } from '@/app/commands/CommandPalette'
import { registerCommands } from '@/kernel'
import { formatShortcut } from '@/app/commands/shortcuts'
import { useGlobalShortcuts } from '@/app/commands/useShortcuts'
import { useFileCommands, usePaletteVault } from '@/app/files-host'
import { useNotesCommands } from '@/app/notes-host'
import { useDrawingCommands } from '@/app/drawings-host'
import { useCoursesCommands } from '@/app/courses-host'
import { useReviewCommands } from '@/app/review-host'
import { FocusSlot } from '@/app/focus-host'
import { AttentionStripSlot, AttentionTopBarSlot, useAttention } from '@/app/attention-host'
import { StudyStripSlot, useStudyCommands } from '@/app/study-host'
import { useDecksCommands } from '@/app/decks-host'
import { useQuestionsCommands } from '@/app/questions-host'
import { useBlogCommands } from '@/app/blog-host'
import { useTracksCommands } from '@/app/tracks-host'
import { useReadingsCommands } from '@/app/readings-host'
import { useHealthCommands } from '@/app/health-host'
import { useHomeCommands } from '@/app/home-host'
import { DayCloseSlot, useDayCloseCommands } from '@/app/day-close-host'
import { usePaneCommands, usePaneNotes } from '@/app/panes/commands'
import { useCompanion } from '@/app/panes/panes-host'
import { PaneSwitcher, Workspace } from '@/app/panes/Workspace'
import { navigate, useRoute } from '@/app/router'
import { strings } from '@/app/strings'
import { useTasksHost } from '@/app/tasks-host'
import { useThemeController } from '@/app/theme/ThemeContext'
import { UpdateNotice } from '@/app/offline/OfflineContext'
import { AppUpdateNotice } from '@/app/updates/AppUpdateContext'
import { MusicDockSlot, MusicTopBarSlot } from '@/app/music-host'
import { GuideButton } from '@/app/guides/guides-host'
import { AnnouncementLine, useAnnounce } from './Announcer'
import { CaptureDialog } from './CaptureDialog'
import { MoveDialogHost } from '@/features/notes/files'
import { useFilesHost } from '@/app/files-host'
import { useLogVersion } from '@/app/events-host'
import { useNavCounts } from './nav-counts'
import { NavList, routeLabel } from './NavList'
import { areaOf, hiddenCommands } from './nav-model'
import { useAreaActions, useNavLayout } from './nav-layout'
import { ProfileEntry } from '@/app/profile-host'
import { openShortcuts, ShortcutsHost } from '@/app/reading-host'
import { useNavMode, useNavModeState } from '@/app/NavModeContext'
import { loadMenuBar } from './menubar-loader'
import type { AppMenuBarProps } from './menubar/AppMenuBar'
import { MenuBarStandIn } from './MenuBarStandIn'
import { NewMenu } from './NewMenu'
import { BrandMark } from './BrandMark'
import { PhoneMenu } from './PhoneMenu'
import { SidebarFiles } from './SidebarFiles'
import { DesktopShellHost, useDesktopTitleBar } from '@/app/desktop-shell/DesktopShellHost'
import type { SidebarState } from './sidebar-state'
import './shell.css'

const SIDEBAR_MOTION_MS = 180

/** The menu bar loads apart; until it is there (or if it cannot load), plain links stand in. */
const LazyMenuBar = lazy<ComponentType<AppMenuBarProps>>(() =>
  loadMenuBar().then(
    (module) => ({ default: module.AppMenuBar }),
    () => ({ default: MenuBarStandIn }),
  ),
)
const PHONE_QUERY = '(max-width: 640px)'
const NO_COUNTS = {}

type SidebarMotion = 'none' | 'collapsing' | 'expanding'

/**
 * Collapses after the sidebar has faded out, and fades it in after it is back in the grid. The
 * state changes once it is saved on the device (see SidebarState), so the motion waits for it.
 */
function useSidebar(sidebar: SidebarState) {
  const collapsed = useSyncExternalStore(sidebar.subscribe, sidebar.getSnapshot)
  const [motion, setMotion] = useState<SidebarMotion>('none')
  const busy = useRef(false)

  const toggle = useCallback(() => {
    if (busy.current) return
    busy.current = true
    const reduce = reducedMotion()
    const done = () => {
      setMotion('none')
      busy.current = false
    }
    if (!sidebar.getSnapshot()) {
      if (reduce) {
        void sidebar.setCollapsed(true).then(done)
        return
      }
      setMotion('collapsing')
      setTimeout(() => {
        void sidebar.setCollapsed(true).then(done)
      }, SIDEBAR_MOTION_MS)
    } else {
      // Set first: while still collapsed it shows nothing, and it is in place when the grid opens.
      if (!reduce) setMotion('expanding')
      void sidebar.setCollapsed(false).then(() => {
        if (reduce) done()
        else setTimeout(done, SIDEBAR_MOTION_MS)
      })
    }
  }, [sidebar])

  const state = collapsed ? 'collapsed' : motion === 'none' ? 'expanded' : motion
  return { collapsed, state, toggle }
}

export interface ShellProps {
  sidebar: SidebarState
  apple: boolean
}

/** The window: a tinted L-frame (sidebar and top bar) around the white sheet the screens live on. */
export function Shell({ sidebar, apple }: ShellProps) {
  const route = useRoute()
  const theme = useThemeController()
  const session = useSession()
  const announce = useAnnounce()
  const { collapsed, state, toggle } = useSidebar(sidebar)
  const navMode = useNavMode()
  const navModeState = useNavModeState()
  const menubar = navMode === 'menubar'
  // With the menu bar, the sidebar belongs to Notas: it shows only "Minhas notas", and only there.
  const inNotes = areaOf(route) === 'notes'
  // Notes beside a course have their tree in their own pane, on its outer edge: not here.
  const beside = useCompanion().shown
  const sidebarHidden = menubar && (!inNotes || beside)
  // That tree folds with its own button (this device's prefs), so a hidden sidebar has no toggle.
  const toggleHidden = sidebarHidden
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteOpener = useRef<HTMLElement | null>(null)
  const sidebarId = useId()
  const topBar = useRef<HTMLElement>(null)
  const brand = useRef<HTMLDivElement>(null)
  const titleBar = useDesktopTitleBar([topBar, brand])

  // A layout effect, like the global shortcut listener: a shortcut pressed as soon as the screen
  // appears must find its command already registered.
  useLayoutEffect(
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
          when: () => !matchMedia(PHONE_QUERY).matches && !toggleHidden,
        },
        {
          id: 'nav.mode',
          title: menubar ? strings.commands.useSidebar : strings.commands.useMenuBar,
          group: strings.commands.groups.appearance,
          keywords: ['barra de menus', 'menu', 'barra lateral', 'navegacao', 'sidebar', 'menubar'],
          run: () => navModeState.setMode(menubar ? 'sidebar' : 'menubar'),
          when: () => !matchMedia(PHONE_QUERY).matches,
        },
        {
          id: 'vault.export',
          title: strings.commands.exportVault,
          group: strings.commands.groups.vault,
          keywords: ['backup', 'copia', 'seguranca', 'exportar', 'vault', 'zip', 'baixar'],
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
        {
          id: 'help.shortcuts',
          title: strings.commands.showShortcuts,
          group: strings.commands.groups.help,
          keywords: ['atalhos', 'teclado', 'teclas', 'shortcuts', 'ajuda'],
          run: openShortcuts,
        },
      ]),
    [announce, collapsed, menubar, navModeState, session, theme, toggle, toggleHidden],
  )
  useGlobalShortcuts(apple)
  useNotesCommands()
  usePaneNotes()
  usePaneCommands()
  const showSidebar = useCallback(() => {
    void sidebar.setCollapsed(false)
  }, [sidebar])
  useFileCommands({ showSidebar })
  useDrawingCommands()
  useCoursesCommands()
  useReviewCommands()
  useStudyCommands()
  useTracksCommands()
  useDecksCommands()
  useQuestionsCommands()
  useReadingsCommands()
  useHealthCommands()
  useHomeCommands()
  useDayCloseCommands()
  useBlogCommands()
  const paletteVault = usePaletteVault()
  const { actions } = useFilesHost()
  const { today } = useTasksHost()
  const allCounts = useNavCounts(today, useLogVersion())
  const attention = useAttention()
  // Tela enxuta hides the quiet numbers of the navigation.
  const counts = attention.lean ? NO_COUNTS : allCounts
  const menuBarRow = menubar && !attention.menuBarHidden
  const layout = useNavLayout()
  const areaActions = useAreaActions()
  const hidden = useMemo(() => hiddenCommands(layout), [layout])
  // "Minhas notas" is the notes' own tree: it goes with Notas.
  const filesShown = !layout.hidden.has('notes')

  const sidebarLabel = collapsed ? strings.shell.expandSidebar : strings.shell.collapseSidebar
  const paletteShortcut = formatShortcut('Mod+K', apple)

  return (
    <div
      className="app-shell"
      data-sidebar={state}
      data-nav={navMode}
      data-nav-sidebar={sidebarHidden ? 'hidden' : 'shown'}
      data-menubar-row={menubar && !menuBarRow ? 'hidden' : undefined}
      data-lean={attention.lean ? '' : undefined}
      {...titleBar}
    >
      <aside className="app-sidebar" id={sidebarId} inert={collapsed || sidebarHidden}>
        <div className="app-brand" ref={brand}>
          <BrandMark />
          <span className="app-brand-name">{strings.appName}</span>
        </div>
        <nav aria-label={strings.nav.label} className="app-nav" data-tour="nav">
          <NavList
            current={route}
            groups={layout.groups}
            areaActions={areaActions}
            counts={counts}
            between={beside || !filesShown ? null : <SidebarFiles route={route} apple={apple} />}
            profile={<ProfileEntry current={areaOf(route) === 'profile'} />}
          />
        </nav>
      </aside>

      <header className="app-topbar" ref={topBar}>
        <div className="app-topbar-start">
          <IconButton
            className="app-desktop-only app-sidebar-toggle"
            hidden={toggleHidden}
            label={sidebarLabel}
            icon={<PanelLeft />}
            shortcut={formatShortcut('Mod+B', apple)}
            ground="frame"
            aria-expanded={!collapsed}
            aria-controls={sidebarId}
            onClick={toggle}
          />
          <span className="app-phone-only">
            <PhoneMenu
              route={route}
              apple={apple}
              counts={counts}
              groups={layout.groups}
              files={filesShown}
            />
          </span>
          {menubar ? (
            <p className="app-module app-where app-desktop-only">
              <BrandMark />
              <span className="app-brand-name">{strings.appName}</span>
            </p>
          ) : collapsed ? (
            <p className="app-module app-where app-desktop-only">
              <BrandMark />
              <span className="app-brand-name">{strings.appName}</span>
              <span className="app-where-area">{routeLabel(route)}</span>
            </p>
          ) : null}
          <p className="app-topbar-title app-phone-only">{routeLabel(route)}</p>
          <span className="app-desktop-only">
            <NewMenu apple={apple} hiddenCommands={hidden} />
          </span>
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
          <UpdateNotice />
          <AppUpdateNotice />
          <DesktopShellHost />
          <div className="app-module app-module-focus">
            <FocusSlot />
          </div>
          <AttentionTopBarSlot />
          <MusicTopBarSlot />
          <GuideButton />
          <span className="app-phone-only">
            <PaneSwitcher />
          </span>
          <span className="app-phone-only">
            <NewMenu apple={apple} compact hiddenCommands={hidden} />
          </span>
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

      {menuBarRow ? (
        <div className="app-menubar-row app-desktop-only" data-tour="nav">
          <Suspense fallback={<MenuBarStandIn route={route} layout={layout} />}>
            <LazyMenuBar
              route={route}
              counts={counts}
              layout={layout}
              areaActions={areaActions}
              showSidebar={showSidebar}
            />
          </Suspense>
          <div className="app-menubar-profile">
            <ProfileEntry current={areaOf(route) === 'profile'} />
          </div>
        </div>
      ) : null}

      <main className="app-sheet" data-route={route.name === 'module' ? route.module : route.name}>
        <AttentionStripSlot />
        <StudyStripSlot />
        <Workspace apple={apple} />
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        apple={apple}
        openerRef={paletteOpener}
        vault={paletteVault}
        hiddenCommands={hidden}
      />
      {/* Mounted once, here, so no navigation, pane change or theme change ever remounts it. */}
      <MusicDockSlot />
      <MoveDialogHost actions={actions} />
      <CaptureDialog />
      <DayCloseSlot />
      <ShortcutsHost apple={apple} />
    </div>
  )
}
