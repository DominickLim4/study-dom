import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  getModules,
  go,
  registerModuleCommands,
  useModuleHost,
  type Announce,
  type ModulePane,
} from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import type { AttemptInput, RecordResult } from '@/vault'
import type { AreaLayout, AreaSizes, WorkspaceActions } from './area'
import { ProblemsContext, type LoadedProblems, type ProblemsCode } from './context'
import { problemsLabels as text } from './labels'
import { PROBLEMS_ID, problemPlace } from './places'
import { provideNewProblem } from './requests'

// Problemas' provider, mounted around the shell while a vault is open. The area's code (the list,
// the workspace, the save pipeline of a problem's files) loads on first use; CodeMirror and the
// code runner load later still, with a workspace. What must work without it lives here: the
// changes a closed page left in a problem's files, taken up when the vault opens; the "Novo
// problema" guide; running and concluding from the palette, for the workspace in the focused pane;
// and the sizes of the workspace's areas, kept on the device. Light: the first load carries it.

let loadingCode: Promise<ProblemsCode> | null = null

/** The area's code, kept once it arrived; a failed load is forgotten, so the next try loads. */
function loadCode(): Promise<ProblemsCode> {
  loadingCode ??= import('./area').catch((error: unknown) => {
    loadingCode = null
    throw error
  })
  return loadingCode
}

/** Tries again to adopt changes of a page that just reloaded and still held its lock. */
const RECOVERY_RETRIES_MS = [300, 1500, 5000]
/** The device's drafts of a problem's files (the save pipeline's keys). */
const DRAFT_PREFIX = 'problem-file:'
/** The sizes of the workspace's areas, on the device. */
const AREAS_KEY = 'problem-areas'

function nameOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function readAreas(value: unknown): AreaSizes {
  const sizes = (item: unknown, length: number): readonly number[] | undefined =>
    Array.isArray(item) &&
    item.length === length &&
    item.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 100)
      ? (item as number[])
      : undefined
  if (typeof value !== 'object' || value === null) return {}
  const record = value as Record<string, unknown>
  const main = sizes(record['main'], 2)
  const side = sizes(record['side'], 2)
  const stack = sizes(record['stack'], 3)
  return {
    ...(main === undefined ? {} : { main }),
    ...(side === undefined ? {} : { side }),
    ...(stack === undefined ? {} : { stack }),
  }
}

interface Loader {
  ensure: () => Promise<LoadedProblems>
  getLoaded: () => LoadedProblems | null
  subscribe: (listener: () => void) => () => void
  /** Saves and closes the problem files of this vault; a later ensure() starts over. */
  close: () => void
}

function createLoader(
  options: Omit<Parameters<ProblemsCode['createProblemsRuntime']>[0], 'now'>,
  announce: Announce,
): Loader {
  let pending: Promise<LoadedProblems> | null = null
  let loaded: LoadedProblems | null = null
  const listeners = new Set<() => void>()
  const set = (next: LoadedProblems | null) => {
    loaded = next
    for (const listener of [...listeners]) listener()
  }
  return {
    ensure() {
      if (pending !== null) return pending
      const promise = loadCode().then((code) => {
        const runtime = code.createProblemsRuntime(options)
        runtime.onNotice((notice) => {
          const name = nameOf(notice.path)
          if (notice.kind === 'recovered') announce(text.recovered(name), 'positive')
          else announce(text.recoveryNeedsYou(name), 'negative')
        })
        return { code, runtime }
      })
      pending = promise
      promise.then(
        (result) => {
          if (pending === promise) set(result)
          else result.runtime.dispose()
        },
        () => {
          if (pending === promise) pending = null
        },
      )
      return promise
    },
    getLoaded: () => loaded,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      const previous = pending
      pending = null
      if (loaded !== null) set(null)
      void previous?.then(
        (result) => {
          void result.runtime.flushAll().finally(() => {
            result.runtime.dispose()
          })
        },
        () => undefined,
      )
    },
  }
}

export function ProblemsProvider({ children }: { children: ReactNode }) {
  const host = useModuleHost()
  const { announce, local } = host
  const session = useSession()
  const vault = useOpenVault()

  // Attempts are written through the device's outbox, as every event of the log.
  const recordAttempt = useCallback(
    (input: AttemptInput): Promise<RecordResult> =>
      host.record((log, device) => log.newAttemptEvent(input, device)),
    [host],
  )

  const loader = useMemo(
    () =>
      createLoader(
        {
          fs: vault.fs,
          recovery: session.recovery(),
          registerPendingWrite: session.registerPendingWrite,
          recordAttempt,
        },
        announce,
      ),
    [announce, recordAttempt, session, vault],
  )
  const loaded = useSyncExternalStore(loader.subscribe, loader.getLoaded)
  const ensure = loader.ensure

  // A new vault: the problem files of the previous one are saved and closed.
  useEffect(
    () => () => {
      loader.close()
    },
    [loader],
  )

  // Changes to problem files left by a page that closed are taken up when the vault opens.
  useEffect(() => {
    const store = session.recovery()
    if (store === null) return
    let cancelled = false
    const isCancelled = () => cancelled
    const check = async () => {
      await store.adoptOrphans().catch(() => [])
      if (isCancelled()) return
      if (!store.keys().some((key) => key.startsWith(DRAFT_PREFIX))) return
      const { runtime } = await ensure()
      if (!isCancelled()) await runtime.recover()
    }
    void check().catch(() => undefined)
    const timers = RECOVERY_RETRIES_MS.map((ms) =>
      setTimeout(() => {
        void check().catch(() => undefined)
      }, ms),
    )
    return () => {
      cancelled = true
      for (const timer of timers) clearTimeout(timer)
    }
  }, [ensure, session])

  // ---- the workspace areas, remembered on the device ----------------------------------------
  const [initialAreas, setInitialAreas] = useState<AreaSizes | null>(null)
  const areasRef = useRef<AreaSizes>({})
  useEffect(() => {
    let alive = true
    local.get<unknown>(AREAS_KEY).then(
      (stored) => {
        if (!alive) return
        areasRef.current = readAreas(stored)
        setInitialAreas(areasRef.current)
      },
      () => {
        if (alive) setInitialAreas({})
      },
    )
    return () => {
      alive = false
    }
  }, [local])
  const areas = useMemo<AreaLayout>(
    () => ({
      initial: initialAreas ?? {},
      save(sizes) {
        areasRef.current = { ...areasRef.current, ...sizes }
        local.set(AREAS_KEY, areasRef.current).catch(() => undefined)
      },
    }),
    [initialAreas, local],
  )

  // ---- the workspaces' commands -------------------------------------------------------------
  const workspaces = useRef(new Map<string, { pane: ModulePane; actions: WorkspaceActions }>())
  const registerWorkspace = useCallback((pane: ModulePane, actions: WorkspaceActions) => {
    const entry = { pane, actions }
    workspaces.current.set(pane.id, entry)
    return () => {
      if (workspaces.current.get(pane.id) === entry) workspaces.current.delete(pane.id)
    }
  }, [])
  const focusedWorkspace = useCallback(() => {
    for (const { pane, actions } of workspaces.current.values()) {
      if (pane.focused()) return actions
    }
    return undefined
  }, [])

  const [newOpen, setNewOpen] = useState(false)
  const openNew = useCallback(() => {
    // The guide comes with the area's code: load it first, then open.
    ensure().then(
      () => {
        setNewOpen(true)
      },
      () => {
        announce(text.loadFailed, 'negative')
      },
    )
  }, [announce, ensure])
  useEffect(() => provideNewProblem(openNew), [openNew])

  const created = useCallback(
    (dir: VaultPath, title: string) => {
      go(problemPlace(dir))
      announce(text.created(title), 'positive')
    },
    [announce],
  )

  useEffect(() => {
    const definition = getModules().byId(PROBLEMS_ID)
    if (definition === undefined) return undefined
    return registerModuleCommands(definition, [
      {
        id: 'problems.run',
        title: text.runTests,
        keywords: ['executar', 'rodar', 'testes', 'casos', 'run'],
        run: () => {
          focusedWorkspace()?.run()
        },
        when: () => focusedWorkspace()?.canRun() === true,
      },
      {
        id: 'problems.conclude',
        title: text.concludeAttempt,
        keywords: ['concluir', 'tentativa', 'registrar', 'attempt'],
        run: () => {
          focusedWorkspace()?.conclude()
        },
        when: () => focusedWorkspace()?.canConclude() === true,
      },
    ])
  }, [focusedWorkspace])

  const problems = useMemo(
    () => ({ ensure, loaded, openNew, registerWorkspace, areas }),
    [areas, ensure, loaded, openNew, registerWorkspace],
  )
  const Guide = loaded?.code.ProblemGuide
  return (
    <ProblemsContext value={problems}>
      {children}
      {Guide === undefined ? null : (
        <Guide
          key={vault.info.vaultId}
          open={newOpen}
          onClose={() => {
            setNewOpen(false)
          }}
          onCreated={created}
        />
      )}
    </ProblemsContext>
  )
}
