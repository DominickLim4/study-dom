import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { FocusController, FocusTopic } from '@/features/focus'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { pathKey, type FocusSubject } from '@/vault'
import { registerCommands } from './commands/registry'
import { useCoursesHost } from './courses-host'
import { useEventsHost } from './events-host'
import { usePanes } from './panes/panes-host'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// The focus timer for the whole app. Its code (and the session model, which reaches the event
// schemas) loads right after the first screen. A session started in one tab is seen by the others:
// each write is announced on a BroadcastChannel and the others read the store again.

type FocusModule = typeof import('@/features/focus')

let modulePromise: Promise<FocusModule> | null = null

function loadFocusModule(): Promise<FocusModule> {
  modulePromise ??= import('@/features/focus').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

interface FocusHost {
  loaded: { module: FocusModule; controller: FocusController } | null
  /** What the focused pane shows, as a focus subject. */
  topic: () => Promise<FocusTopic | null>
  labelOf: (subject: FocusSubject) => string
}

const FocusHostContext = createContext<FocusHost | null>(null)

const DEFAULT_MINUTES = 25

function fileTitle(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.(md|excalidraw)$/iu, '')
}

export function FocusHostProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const vault = useOpenVault()
  const session = useSession()
  const events = useEventsHost()
  const { catalog } = useCoursesHost()
  const panes = usePanes()
  const announce = useAnnounce()
  const vaultId = vault.info.vaultId
  const [loaded, setLoaded] = useState<FocusHost['loaded']>(null)

  useEffect(() => {
    let alive = true
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel(`study-dom-focus:${vaultId}`)
    loadFocusModule().then(
      (module) => {
        if (!alive) return
        const controller = module.createFocusController({
          local,
          vaultId,
          device: () => events.device(),
          record: (event) => events.record(() => event),
          broadcast: () => {
            channel?.postMessage('changed')
          },
        })
        if (channel !== null) {
          channel.onmessage = () => {
            void controller.refresh()
          }
        }
        void controller.refresh()
        setLoaded({ module, controller })
      },
      () => undefined,
    )
    return () => {
      alive = false
      channel?.close()
      setLoaded(null)
    }
  }, [events, local, vaultId])

  const labelOf = useCallback(
    (subject: FocusSubject): string => {
      if (subject.path !== undefined) {
        return catalog.get(subject.path)?.title ?? fileTitle(subject.path)
      }
      return subject.id ?? ''
    },
    [catalog],
  )

  const topic = useCallback(async (): Promise<FocusTopic | null> => {
    const layout = panes.store.getSnapshot()
    const route = layout.panes.find((pane) => pane.id === layout.focused)?.route
    const index = session.index()
    if (route === undefined) return null
    const make = (kind: FocusSubject['kind'], path: VaultPath, id?: string): FocusTopic => ({
      subject: id === undefined ? { kind, path } : { kind, id, path },
      label: catalog.get(path)?.title ?? fileTitle(path),
    })
    switch (route.name) {
      case 'note': {
        const typed = catalog.get(route.path)
        if (typed?.type === 'lesson') {
          return make('lesson', route.path, catalog.lessonAt(route.path)?.lesson.id)
        }
        const id = (await index?.note(route.path).catch(() => null))?.id
        if (typed?.type === 'course') return make('course', route.path, id)
        if (typed?.type === 'problem') {
          const problems = (await index?.problems().catch(() => [])) ?? []
          const found = problems.find((problem) => pathKey(problem.path) === pathKey(route.path))
          return make('problem', route.path, found?.id)
        }
        return make('note', route.path, id)
      }
      case 'problem': {
        const problems = (await index?.problems().catch(() => [])) ?? []
        const found = problems.find((problem) => pathKey(problem.dir) === pathKey(route.dir))
        return make('problem', found?.path ?? `${route.dir}/problem.md`, found?.id)
      }
      case 'course': {
        // A lesson on its course's screen is the lesson studied; the presentation, the course.
        const lesson = route.lesson === undefined ? null : catalog.lessonIn(route.dir, route.lesson)
        if (lesson?.lesson.path != null) {
          return make('lesson', lesson.lesson.path, lesson.lesson.id)
        }
        const courses = (await index?.courses().catch(() => [])) ?? []
        const found = courses.find((course) => pathKey(course.dir) === pathKey(route.dir))
        return make('course', found?.path ?? `${route.dir}/course.md`, found?.id)
      }
      case 'drawing':
        return make('drawing', route.path)
      default:
        return null
    }
  }, [catalog, panes.store, session])

  const host = useMemo(() => ({ loaded, topic, labelOf }), [labelOf, loaded, topic])

  // The palette's focus commands, offered according to the session's state.
  const controller = loaded?.controller ?? null
  const state = useSyncExternalStore(
    (listener) => controller?.subscribe(listener) ?? (() => undefined),
    () => controller?.getState() ?? null,
  )
  const running = state?.session !== null && state?.session !== undefined
  const paused = state?.progress?.paused === true
  useEffect(() => {
    if (controller === null) return
    return registerCommands([
      {
        id: 'focus.start',
        title: strings.commands.startFocus,
        group: strings.commands.groups.focus,
        keywords: ['foco', 'pomodoro', 'timer', 'concentrar', 'iniciar'],
        run: async () => {
          const found = await topic().catch(() => null)
          await controller.start(DEFAULT_MINUTES * 60_000, found?.subject)
          announce(strings.focus.started(DEFAULT_MINUTES), 'positive')
        },
        when: () => !running,
      },
      {
        id: 'focus.toggle',
        title: paused ? strings.commands.resumeFocus : strings.commands.pauseFocus,
        group: strings.commands.groups.focus,
        keywords: ['foco', 'pausar', 'retomar', 'timer'],
        run: () => (paused ? controller.resume() : controller.pause()),
        when: () => running,
      },
      {
        id: 'focus.stop',
        title: strings.commands.stopFocus,
        group: strings.commands.groups.focus,
        keywords: ['foco', 'encerrar', 'parar', 'timer'],
        run: () => controller.stop(),
        when: () => running,
      },
    ])
  }, [announce, controller, paused, running, topic])

  return <FocusHostContext value={host}>{children}</FocusHostContext>
}

/** The timer in the top bar, once its code has loaded. */
export function FocusSlot() {
  const host = useContext(FocusHostContext)
  const announce = useAnnounce()
  const say = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive', ending = false) => {
      // A session's ending is a break: news held by the attention mode comes out after it.
      announce(message, tone, ending ? { ending: true } : {})
    },
    [announce],
  )
  if (host?.loaded == null) return null
  const { FocusTimer } = host.loaded.module
  return (
    <FocusTimer
      controller={host.loaded.controller}
      topic={host.topic}
      labelOf={host.labelOf}
      announce={say}
    />
  )
}

/** The focus timer itself, once its code has loaded (Estudar agora starts and stops it). */
export function useFocusController(): FocusController | null {
  const host = useContext(FocusHostContext)
  return host?.loaded?.controller ?? null
}

/** The running focus session's clock, for the attention mode's time bar; null when none runs. */
export function useFocusClock(): {
  elapsedMs: number
  remainingMs: number
  plannedMs: number
  countUp: boolean
  paused: boolean
} | null {
  const host = useContext(FocusHostContext)
  const controller = host?.loaded?.controller ?? null
  const state = useSyncExternalStore(
    (listener) => controller?.subscribe(listener) ?? (() => undefined),
    () => controller?.getState() ?? null,
  )
  return useMemo(() => {
    const session = state?.session ?? null
    const progress = state?.progress ?? null
    if (session === null || progress === null) return null
    return {
      elapsedMs: progress.elapsedMs,
      remainingMs: progress.remainingMs,
      plannedMs: session.plannedMs,
      countUp: session.countUp === true,
      paused: progress.paused,
    }
  }, [state])
}
