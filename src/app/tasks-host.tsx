import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  createTaskWriter,
  isTaskView,
  useToday,
  type TaskActions,
  type TaskViewName,
} from '@/features/tasks'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { registerCommands } from './commands/registry'
import { useFilesHost } from './files-host'
import { useNotesHost } from './notes-host'
import { navigate, routeHref } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Tasks for the whole app: one writer per open vault (it reports in the status line), today's
// local date, the view used last on this device, and the quick capture dialog's state.

const VIEW_KEY = 'tasks-view'

interface TasksHost {
  actions: TaskActions
  today: string
  /** The view used last on this device; undefined until read. */
  lastView: TaskViewName | null | undefined
  rememberView: (view: TaskViewName) => void
  captureOpen: boolean
  setCaptureOpen: (open: boolean) => void
}

const TasksHostContext = createContext<TasksHost | null>(null)

export function TasksHostProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const { openEntry } = useFilesHost()
  const { ensure } = useNotesHost()
  const today = useToday()
  const [lastView, setLastView] = useState<TaskViewName | null | undefined>(undefined)
  const [captureOpen, setCaptureOpen] = useState(false)

  useEffect(() => {
    let alive = true
    local.get<unknown>(VIEW_KEY).then(
      (stored) => {
        if (alive) setLastView(isTaskView(stored) ? stored : null)
      },
      () => {
        if (alive) setLastView(null)
      },
    )
    return () => {
      alive = false
    }
  }, [local])

  const rememberView = useCallback(
    (view: TaskViewName) => {
      setLastView(view)
      local.set(VIEW_KEY, view).catch(() => undefined)
    },
    [local],
  )

  const openNote = useCallback(
    (path: VaultPath, taskLine?: number) => {
      if (taskLine === undefined) {
        openEntry(path, 'note', { background: false })
        return
      }
      ensure().then(
        ({ runtime }) => {
          runtime.requestFocus(path, taskLine)
          openEntry(path, 'note', { background: false })
        },
        () => {
          openEntry(path, 'note', { background: false })
        },
      )
    },
    [ensure, openEntry],
  )

  const actions = useMemo<TaskActions>(
    () => ({
      writer: createTaskWriter({
        fs: vault.fs,
        flushPending: session.flushPending,
        report: (feedback) => {
          announce(
            feedback.message,
            feedback.tone,
            feedback.action === undefined ? {} : { action: feedback.action },
          )
        },
        openNote,
      }),
      openNote,
      noteHref: (path) => routeHref({ name: 'note', path }),
    }),
    [announce, openNote, session, vault],
  )

  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.tasks',
          title: strings.commands.goTasks,
          group: strings.commands.groups.navigation,
          keywords: ['tarefas', 'tasks', 'todo', 'hoje', 'pendencias'],
          run: () => {
            navigate({ name: 'tasks', view: null })
          },
        },
        {
          id: 'tasks.capture',
          title: strings.commands.captureTask,
          group: strings.commands.groups.tasks,
          keywords: ['anotar', 'nova tarefa', 'capturar', 'todo', 'task', 'adicionar'],
          run: () => {
            setCaptureOpen(true)
          },
        },
      ]),
    [],
  )

  const host = useMemo(
    () => ({ actions, today, lastView, rememberView, captureOpen, setCaptureOpen }),
    [actions, today, lastView, rememberView, captureOpen],
  )
  return <TasksHostContext value={host}>{children}</TasksHostContext>
}

export function useTasksHost(): TasksHost {
  const host = useContext(TasksHostContext)
  if (host === null) throw new Error('useTasksHost needs a TasksHostProvider above it')
  return host
}
