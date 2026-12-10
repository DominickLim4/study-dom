import { useMemo, type ReactNode } from 'react'
import { ModuleHostProvider, type ModuleHost } from '@/kernel'
import { useEventsHost } from './events-host'
import { OfflineHint } from './offline/OfflineContext'
import { useAnnounce } from './shell/Announcer'

// The app's side of the module host port (src/kernel/host.ts): a module's screen announces on the
// app's status line, records through the app's event log and shows the app's offline notice.

export function AppModuleHost({ children }: { children: ReactNode }) {
  const announce = useAnnounce()
  const events = useEventsHost()
  const host = useMemo<ModuleHost>(
    () => ({
      announce,
      record: (make) => events.record((log, device) => make(log, device)),
      OfflineHint,
    }),
    [announce, events],
  )
  return <ModuleHostProvider host={host}>{children}</ModuleHostProvider>
}
