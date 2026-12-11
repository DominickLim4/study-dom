import { Suspense, lazy, useState } from 'react'
import type { Platform } from '@/platform/types'
import { SessionProvider, type FolderBackup, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import { CoursesHostProvider } from './courses-host'
import { DrawingsHostProvider } from './drawings-host'
import { EventsHostProvider } from './events-host'
import { FocusHostProvider } from './focus-host'
import { DecksHostProvider } from './decks-host'
import { QuestionsHostProvider } from './questions-host'
import { BlogHostProvider } from './blog-host'
import { ProfileHostProvider } from './profile-host'
import { TracksHostProvider } from './tracks-host'
import { ErrorBoundary } from './ErrorBoundary'
import { FilesHostProvider } from './files-host'
import { NotesHostProvider } from './notes-host'
import { PanesProvider } from './panes/panes-host'
import { ProblemsHostProvider } from './problems-host'
import { AnnouncerProvider } from './shell/Announcer'
import { TasksHostProvider } from './tasks-host'
import { Shell } from './shell/Shell'
import type { SidebarState } from './shell/sidebar-state'
import { CustomThemesSync, ThemeCommands } from './theme/ThemeCommands'
import { ThemeProvider } from './theme/ThemeContext'
import type { ThemeController } from './theme/theme'
import { VaultGate } from './vault-session/VaultGate'
import { inactiveOffline, type OfflineController } from './offline/controller'
import type { MusicAccounts } from '@/features/music'
import { createAppMusicAccounts } from './music-accounts'
import { createMusicEnabledState, type MusicEnabledState } from './music-enabled'
import { MusicHostProvider } from './music-host'
import { DesktopWindowProvider } from './desktop-shell/DesktopShellHost'
import { NavModeProvider } from './NavModeContext'
import { NoteFacesProvider } from './NoteFacesContext'
import type { NavModeState } from './shell/nav-mode'
import type { NoteFacesState } from './note-faces'
import { OfflineProvider } from './offline/OfflineContext'
import { AppUpdateProvider } from './updates/AppUpdateContext'
import type { AppUpdateController } from './updates/controller'
import { AttentionHostProvider } from './attention-host'
import { GuidesHostProvider } from './guides/guides-host'
import { AppModuleHost } from './module-host'
import { ModuleProviders } from './module-providers'
import type { AttentionState } from './attention-state'
import { ReadingProvider } from './ReadingContext'
import { VaultOpening } from './opening/Opening'
import type { ReadingState } from './reading-state'

// Development only: the palette command that loads example content. In the build this is null
// and the module (with the content behind it) is never bundled.
const SampleCommands = import.meta.env.DEV
  ? lazy(() => import('./samples/SampleCommands').then((m) => ({ default: m.SampleCommands })))
  : null

export interface AppProps {
  platform: Platform
  session: Session
  /** The automatic copy into a folder of the computer; without it, none. */
  folderBackup?: FolderBackup
  theme: ThemeController
  sidebar: SidebarState
  /** ⌘ instead of Ctrl in shortcuts. */
  apple: boolean
  /** The service worker's side in the page; absent in development and tests. */
  offline?: OfflineController
  /** New versions of the app installed on the computer; absent on the web and in tests. */
  appUpdates?: AppUpdateController
  /** The music player's switch on this device; without it the player stays off. */
  music?: MusicEnabledState
  /** The linked music accounts on this device; without them, ones over the same switch. */
  musicAccounts?: MusicAccounts
  /** The default faces of notes on this device; without it, the app's own pair. */
  noteFaces?: NoteFacesState
  /** Sidebar or menu bar on this device; without it, the sidebar. */
  navMode?: NavModeState
  /** The attention mode on this device; without it, no button and no mode. */
  attention?: AttentionState
  /** Leitura e visão on this device; without it, the defaults. */
  reading?: ReadingState
}

/** For callers that do not load the device preferences (tests, development pages): off. */
const musicOff = createMusicEnabledState(
  {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  false,
)

export function App({
  platform,
  session,
  folderBackup,
  theme,
  sidebar,
  apple,
  offline,
  appUpdates,
  music,
  musicAccounts,
  noteFaces,
  navMode,
  attention,
  reading,
}: AppProps) {
  const musicState = music ?? musicOff
  const [accounts] = useState(() => {
    if (musicAccounts !== undefined) return musicAccounts
    const made = createAppMusicAccounts({
      local: platform.local,
      music: musicState,
      flush: () => session.flushPending(),
      desktop: platform.desktop,
    })
    void made.load()
    return made
  })
  return (
    <ErrorBoundary>
      <DesktopWindowProvider desktop={platform.desktop}>
        <ThemeProvider controller={theme}>
          <ReadingProvider state={reading}>
            <NavModeProvider state={navMode}>
              <NoteFacesProvider state={noteFaces}>
                <SessionProvider
                  session={session}
                  storage={platform.storage}
                  folderBackup={folderBackup}
                >
                  <TooltipProvider>
                    <AnnouncerProvider>
                      <VaultGate local={platform.local}>
                        <PanesProvider local={platform.local}>
                          <EventsHostProvider local={platform.local}>
                            <DrawingsHostProvider>
                              <CoursesHostProvider local={platform.local} apple={apple}>
                                <TracksHostProvider local={platform.local}>
                                  <DecksHostProvider>
                                    <QuestionsHostProvider local={platform.local}>
                                      <BlogHostProvider>
                                        <NotesHostProvider local={platform.local}>
                                          <FilesHostProvider local={platform.local}>
                                            <TasksHostProvider local={platform.local}>
                                              <ProblemsHostProvider local={platform.local}>
                                                <FocusHostProvider local={platform.local}>
                                                  <MusicHostProvider
                                                    state={musicState}
                                                    accounts={accounts}
                                                    youtubePlays={
                                                      platform.desktop?.youtubePlays ?? true
                                                    }
                                                  >
                                                    <OfflineProvider
                                                      controller={offline ?? inactiveOffline}
                                                    >
                                                      <AppUpdateProvider
                                                        controller={appUpdates ?? null}
                                                      >
                                                        <ProfileHostProvider local={platform.local}>
                                                          <AttentionHostProvider
                                                            state={attention}
                                                            sidebar={sidebar}
                                                            local={platform.local}
                                                          >
                                                            <GuidesHostProvider
                                                              local={platform.local}
                                                            >
                                                              <AppModuleHost>
                                                                <ModuleProviders>
                                                                  <Shell
                                                                    sidebar={sidebar}
                                                                    apple={apple}
                                                                  />
                                                                </ModuleProviders>
                                                              </AppModuleHost>
                                                            </GuidesHostProvider>
                                                          </AttentionHostProvider>
                                                          {/* After the shell, so its commands come first in the palette. */}
                                                          <ThemeCommands />
                                                          <CustomThemesSync />
                                                          {/* Over the shell, once, after a vault is created here. */}
                                                          <VaultOpening local={platform.local} />
                                                          {SampleCommands === null ? null : (
                                                            <Suspense fallback={null}>
                                                              <SampleCommands />
                                                            </Suspense>
                                                          )}
                                                        </ProfileHostProvider>
                                                      </AppUpdateProvider>
                                                    </OfflineProvider>
                                                  </MusicHostProvider>
                                                </FocusHostProvider>
                                              </ProblemsHostProvider>
                                            </TasksHostProvider>
                                          </FilesHostProvider>
                                        </NotesHostProvider>
                                      </BlogHostProvider>
                                    </QuestionsHostProvider>
                                  </DecksHostProvider>
                                </TracksHostProvider>
                              </CoursesHostProvider>
                            </DrawingsHostProvider>
                          </EventsHostProvider>
                        </PanesProvider>
                      </VaultGate>
                    </AnnouncerProvider>
                  </TooltipProvider>
                </SessionProvider>
              </NoteFacesProvider>
            </NavModeProvider>
          </ReadingProvider>
        </ThemeProvider>
      </DesktopWindowProvider>
    </ErrorBoundary>
  )
}
