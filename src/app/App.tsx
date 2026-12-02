import type { Platform } from '@/platform/types'
import { SessionProvider, type Session } from '@/session'
import { TooltipProvider } from '@/ui'
import { CoursesHostProvider } from './courses-host'
import { DrawingsHostProvider } from './drawings-host'
import { EventsHostProvider } from './events-host'
import { FocusHostProvider } from './focus-host'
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
import { ThemeCommands } from './theme/ThemeCommands'
import { ThemeProvider } from './theme/ThemeContext'
import type { ThemeController } from './theme/theme'
import { VaultGate } from './vault-session/VaultGate'
import { inactiveOffline, type OfflineController } from './offline/controller'
import { OfflineProvider } from './offline/OfflineContext'

export interface AppProps {
  platform: Platform
  session: Session
  theme: ThemeController
  sidebar: SidebarState
  /** ⌘ instead of Ctrl in shortcuts. */
  apple: boolean
  /** The service worker's side in the page; absent in development and tests. */
  offline?: OfflineController
}

export function App({ platform, session, theme, sidebar, apple, offline }: AppProps) {
  return (
    <ErrorBoundary>
      <ThemeProvider controller={theme}>
        <SessionProvider session={session} storage={platform.storage}>
          <TooltipProvider>
            <AnnouncerProvider>
              <VaultGate local={platform.local}>
                <PanesProvider local={platform.local}>
                  <EventsHostProvider local={platform.local}>
                    <DrawingsHostProvider>
                      <CoursesHostProvider local={platform.local} apple={apple}>
                        <TracksHostProvider>
                          <NotesHostProvider local={platform.local}>
                            <FilesHostProvider local={platform.local}>
                              <TasksHostProvider local={platform.local}>
                                <ProblemsHostProvider local={platform.local}>
                                  <FocusHostProvider local={platform.local}>
                                    <OfflineProvider controller={offline ?? inactiveOffline}>
                                      <Shell sidebar={sidebar} apple={apple} />
                                      {/* After the shell, so its commands come first in the palette. */}
                                      <ThemeCommands />
                                    </OfflineProvider>
                                  </FocusHostProvider>
                                </ProblemsHostProvider>
                              </TasksHostProvider>
                            </FilesHostProvider>
                          </NotesHostProvider>
                        </TracksHostProvider>
                      </CoursesHostProvider>
                    </DrawingsHostProvider>
                  </EventsHostProvider>
                </PanesProvider>
              </VaultGate>
            </AnnouncerProvider>
          </TooltipProvider>
        </SessionProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
