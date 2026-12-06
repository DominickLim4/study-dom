import { useCallback, useEffect, useMemo, useState, type Ref } from 'react'
import type { BrokenLink, FindingPlace, HealthData } from '@/features/health'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import { Button, Spinner } from '@/ui'
import type { VaultIndex } from '@/vault'
import { registerCommands } from './commands/registry'
import { useNotesHost } from './notes-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneScope } from './panes/panes-host'
import { linkTarget, placeOf } from './health-places'
import { navigate, routeHref } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Saúde dos dados, composed here: the feature draws the report the index makes (nothing is read
// from the files for it); this host says where each finding opens (a note at the link or the card,
// a problem, a roadmap) and creates the note a broken link asks for, the way the editor does.

type HealthModule = typeof import('@/features/health')

let modulePromise: Promise<HealthModule> | null = null

export function loadHealthModule(): Promise<HealthModule> {
  modulePromise ??= import('@/features/health').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

function useHealthModule() {
  const [module, setModule] = useState<HealthModule | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    loadHealthModule().then(
      (loaded) => {
        if (current) setModule(() => loaded)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { module, failed, retry }
}

export function HealthRoute({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const { module, failed, retry } = useHealthModule()
  const { ensure } = useNotesHost()
  const announce = useAnnounce()
  const pane = usePaneScope()

  const [attempt, setAttempt] = useState(0)
  const read = useMemo(
    () => (index: VaultIndex) => index.health(),
    // A new reader for each attempt: useIndexData reads again when its reader changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt],
  )
  const measured = useIndexData(read)

  const open = useCallback(
    (place: FindingPlace) => {
      const { route, reveal } = placeOf(place)
      if (reveal === null || route.name !== 'note') {
        pane.navigate(route)
        return
      }
      const path: VaultPath = route.path
      ensure().then(
        ({ runtime }) => {
          runtime.requestReveal(path, reveal)
          pane.navigate(route)
        },
        () => {
          pane.navigate(route)
        },
      )
    },
    [ensure, pane],
  )

  const createNote = useCallback(
    (finding: BrokenLink) => {
      ensure()
        .then(async ({ runtime }) => {
          const created = await runtime.workspace.createLinkedNote(
            linkTarget(finding.target),
            finding.path,
          )
          const title = created.slice(created.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
          announce(strings.health.created(title), 'positive')
          runtime.requestFocus(created)
          pane.navigate({ name: 'note', path: created })
        })
        .catch(() => {
          announce(strings.health.createFailed, 'negative')
        })
    },
    [announce, ensure, pane],
  )

  if (module === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.commands.health}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.health.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.health.loading}
            </p>
          )}
        </div>
      </div>
    )
  }

  const data: HealthData =
    measured.status === 'ready'
      ? { status: 'ready', report: measured.value }
      : measured.status === 'error'
        ? { status: 'error' }
        : { status: 'loading' }

  const { HealthScreen } = module
  return (
    <HealthScreen
      headingRef={headingRef}
      data={data}
      onRetry={() => {
        setAttempt((value) => value + 1)
      }}
      placeHref={(place) => routeHref(placeOf(place).route)}
      onOpen={open}
      onCreateNote={createNote}
    />
  )
}

/** The palette's way to Saúde dos dados (it is also in Configurações › Dados). */
export function useHealthCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'vault.health',
          title: strings.commands.health,
          group: strings.commands.groups.vault,
          keywords: [
            'saúde',
            'saude',
            'vault',
            'links quebrados',
            'link quebrado',
            'notas soltas',
            'órfãs',
            'orfas',
            'arrumar',
            'problemas',
            'cartões',
          ],
          run: () => {
            navigate({ name: 'health' })
          },
        },
      ]),
    [],
  )
}
