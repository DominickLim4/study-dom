import { useMemo, type ReactNode } from 'react'
import { ModuleHostProvider, type MarkdownNode, type ModuleHost } from '@/kernel'
import type { LocalStore } from '@/platform/types'
import { useEventsHost } from './events-host'
import { OfflineHint } from './offline/OfflineContext'
import { useAnnounce } from './shell/Announcer'
import { useThemeController } from './theme/ThemeContext'
import { builtInThemeOf } from './theme/theme'

// The app's side of the module host port (src/kernel/host.ts): a module's screen announces on the
// app's status line, records through the app's event log, shows the app's offline notice, keeps
// what it needs on the device, reads Markdown as the notes do and learns the theme shown.

type Reader = (markdown: string) => MarkdownNode

let reader: Promise<Reader> | null = null

/** The notes' Markdown codec, kept once it arrived; a failed load is forgotten, so the next loads. */
function loadMarkdown(): Promise<Reader> {
  reader ??= import('@/features/notes/markdown/codec').then(
    (codec) => codec.parseMarkdown,
    (error: unknown) => {
      reader = null
      throw error
    },
  )
  return reader
}

export function AppModuleHost({ local, children }: { local: LocalStore; children: ReactNode }) {
  const announce = useAnnounce()
  const events = useEventsHost()
  const theme = useThemeController()
  const host = useMemo<ModuleHost>(
    () => ({
      announce,
      record: (make) => events.record((log, device) => make(log, device)),
      OfflineHint,
      local,
      markdown: loadMarkdown,
      // Read when asked, so a change of theme never makes a new host for the screens.
      builtInTheme: () => {
        const { theme: shown, resolved } = theme.getSnapshot()
        return builtInThemeOf(shown, resolved)
      },
    }),
    [announce, events, local, theme],
  )
  return <ModuleHostProvider host={host}>{children}</ModuleHostProvider>
}
