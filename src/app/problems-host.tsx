import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { AreaLayout, AreaSizes, ProblemsRuntime, WorkspaceActions } from '@/features/problems'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import {
  createEventOutbox,
  createProblem,
  flushOutbox,
  newAttemptEvent,
  recordEvent,
  type AttemptInput,
  type NewProblem,
  type RecordResult,
} from '@/vault'
import { registerCommands } from './commands/registry'
import { deviceId } from './device-id'
import { usePanes } from './panes/panes-host'
import { navigate } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Problems for the whole app. The feature (list, workspace, save pipeline) loads on first use;
// CodeMirror and the code runner load later still, with a workspace. What must work without it
// lives here: this device's id and its outbox of attempts (flushed whenever a vault opens), the
// "Novo problema" dialog, the palette commands, and the remembered sizes of the workspace areas.

type ProblemsModule = typeof import('@/features/problems')

let modulePromise: Promise<ProblemsModule> | null = null

function loadProblemsModule(): Promise<ProblemsModule> {
  modulePromise ??= import('@/features/problems').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

export interface LoadedProblems {
  module: ProblemsModule
  runtime: ProblemsRuntime
}

interface ProblemsHost {
  /** Loads the feature and makes the runtime of the open vault (once). */
  ensure: () => Promise<LoadedProblems>
  loaded: LoadedProblems | null
  /** Shows the "Novo problema" dialog. */
  openNew: () => void
  /** The workspace in pane `paneId` answers the run and conclude commands while focused. */
  registerWorkspace: (paneId: string, actions: WorkspaceActions) => () => void
  areas: AreaLayout
}

const ProblemsHostContext = createContext<ProblemsHost | null>(null)

/** Tries again to adopt changes of a page that just reloaded and still held its lock. */
const RECOVERY_RETRIES_MS = [300, 1500, 5000]
const DRAFT_PREFIX = 'problem-file:'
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
  options: Omit<Parameters<ProblemsModule['createProblemsRuntime']>[0], 'now'>,
  announce: ReturnType<typeof useAnnounce>,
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
      const promise = loadProblemsModule().then((module) => {
        const runtime = module.createProblemsRuntime(options)
        runtime.onNotice((notice) => {
          const name = nameOf(notice.path)
          if (notice.kind === 'recovered') announce(strings.problems.recovered(name), 'positive')
          else announce(strings.problems.recoveryNeedsYou(name), 'negative')
        })
        return { module, runtime }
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

export function ProblemsHostProvider({
  local,
  children,
}: {
  local: LocalStore
  children: ReactNode
}) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const panes = usePanes()
  const vaultId = vault.info.vaultId

  // Attempts are written through an outbox on this device (restriction 31): an attempt that
  // cannot reach the vault waits there and is written when a vault opens again.
  const outbox = useMemo(() => createEventOutbox(local, vaultId), [local, vaultId])
  const device = useMemo(() => {
    const id = deviceId(local)
    id.catch(() => undefined)
    return id
  }, [local])
  const recordAttempt = useCallback(
    async (input: AttemptInput): Promise<RecordResult> => {
      const id = await device
      return recordEvent(vault.fs, outbox, id, newAttemptEvent(input, id))
    },
    [device, outbox, vault],
  )

  useEffect(() => {
    let current = true
    flushOutbox(vault.fs, outbox).then(
      (result) => {
        if (current && result.written > 0) {
          announce(strings.problems.outboxWritten(result.written), 'positive')
        }
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [announce, outbox, vault])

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
  const workspaces = useRef(new Map<string, WorkspaceActions>())
  const registerWorkspace = useCallback((paneId: string, actions: WorkspaceActions) => {
    workspaces.current.set(paneId, actions)
    return () => {
      if (workspaces.current.get(paneId) === actions) workspaces.current.delete(paneId)
    }
  }, [])
  const focusedWorkspace = useCallback(
    () => workspaces.current.get(panes.store.getSnapshot().focused),
    [panes.store],
  )

  const [newOpen, setNewOpen] = useState(false)
  const openNew = useCallback(() => {
    // The dialog comes with the feature: load it first, then open.
    ensure().then(
      () => {
        setNewOpen(true)
      },
      () => {
        announce(strings.problems.loadFailed, 'negative')
      },
    )
  }, [announce, ensure])

  const create = useCallback(
    async (input: NewProblem) => {
      const created = await createProblem(vault.fs, input)
      setNewOpen(false)
      navigate({ name: 'problem', dir: created.dir })
      announce(strings.problems.created(input.title), 'positive')
    },
    [announce, vault],
  )

  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.problems',
          title: strings.commands.goProblems,
          group: strings.commands.groups.navigation,
          keywords: ['problemas', 'algoritmos', 'leetcode', 'exercicios', 'problems'],
          run: () => {
            navigate({ name: 'problems' })
          },
        },
        {
          id: 'problems.new',
          title: strings.commands.newProblem,
          group: strings.commands.groups.problems,
          keywords: ['problema', 'algoritmo', 'leetcode', 'novo', 'criar', 'problem'],
          run: openNew,
        },
        {
          id: 'problems.run',
          title: strings.commands.runTests,
          group: strings.commands.groups.problems,
          keywords: ['executar', 'rodar', 'testes', 'casos', 'run'],
          run: () => {
            focusedWorkspace()?.run()
          },
          when: () => focusedWorkspace()?.canRun() === true,
        },
        {
          id: 'problems.conclude',
          title: strings.commands.concludeAttempt,
          group: strings.commands.groups.problems,
          keywords: ['concluir', 'tentativa', 'registrar', 'attempt'],
          run: () => {
            focusedWorkspace()?.conclude()
          },
          when: () => focusedWorkspace()?.canConclude() === true,
        },
      ]),
    [focusedWorkspace, openNew],
  )

  const host = useMemo(
    () => ({ ensure, loaded, openNew, registerWorkspace, areas }),
    [areas, ensure, loaded, openNew, registerWorkspace],
  )
  const Dialog = loaded?.module.NewProblemDialog
  return (
    <ProblemsHostContext value={host}>
      {children}
      {Dialog === undefined ? null : (
        <Dialog open={newOpen} onOpenChange={setNewOpen} onCreate={create} />
      )}
    </ProblemsHostContext>
  )
}

export function useProblemsHost(): ProblemsHost {
  const host = useContext(ProblemsHostContext)
  if (host === null) throw new Error('useProblemsHost needs a ProblemsHostProvider above it')
  return host
}
