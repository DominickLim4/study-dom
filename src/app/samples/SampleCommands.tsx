import { useEffect } from 'react'
import { registerCommands } from '@/app/commands/registry'
import { useEventsHost } from '@/app/events-host'
import { useAnnounce } from '@/app/shell/Announcer'
import { strings } from '@/app/strings'
import { useOpenVault } from '@/session'

// DEVELOPMENT ONLY. The palette's "Carregar conteúdo de exemplo": fills the open vault with the
// example content (see ./seed). App.tsx mounts this only when `import.meta.env.DEV` holds, and the
// content itself is a dynamic import, so neither reaches the build.

export function SampleCommands(): null {
  const vault = useOpenVault()
  const events = useEventsHost()
  const announce = useAnnounce()
  useEffect(() => {
    let running = false
    return registerCommands([
      {
        id: 'dev.samples.load',
        title: 'Carregar conteúdo de exemplo',
        group: strings.commands.groups.vault,
        keywords: ['exemplo', 'demonstracao', 'amostra', 'seed', 'dev', 'dados'],
        run: async () => {
          if (running) return
          running = true
          try {
            const { seedSampleContent, describeReport } = await import('./seed')
            const report = await seedSampleContent(vault.fs)
            // The index sees the new files; the screens that read the log's totals need telling.
            events.changed()
            announce(describeReport(report), 'positive')
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error)
            announce(`Não foi possível carregar o conteúdo de exemplo: ${detail}`, 'negative')
          } finally {
            running = false
          }
        },
      },
    ])
  }, [announce, events, vault])
  return null
}
