import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { go, placeHref, useModuleHost } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession, useToday } from '@/session'
import { Dialog, DialogContent } from '@/ui'
import type { IndexedTask } from '@/vault'
import { CaptureField } from './CaptureField'
import { TasksContext, type TasksState } from './context'
import { tasksLabels as text } from './labels'
import { provideRequests } from './requests'
import type { TaskActions } from './rows'
import { isTaskView, type TaskViewName } from './views'
import { createTaskWriter } from './writes'

// Tarefas' provider, mounted around the shell while a vault is open: one writer per open vault (it
// reports on the status line and opens a task's note at its line), today's local date, the view
// used last on this device, and the quick capture, drawn here so it opens from any screen (the
// palette, "Novo", the screen's button), offline too. Light: the first load carries it, with what
// Início draws of the tasks (the capture field, the writer).

/** The view used last on this device. */
const VIEW_KEY = 'tasks-view'

export function TasksProvider({ children }: { children: ReactNode }) {
  const { announce, local } = useModuleHost()
  const session = useSession()
  const vault = useOpenVault()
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

  // A task's note opens with the caret on the task's line (the notes' code is asked first).
  const openNote = useCallback((path: VaultPath, taskLine?: number) => {
    go(taskLine === undefined ? { name: 'note', path } : { name: 'note', path, line: taskLine })
  }, [])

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
      noteHref: (path) => placeHref({ name: 'note', path }),
    }),
    [announce, openNote, session, vault],
  )

  const openCapture = useCallback(() => {
    setCaptureOpen(true)
  }, [])

  useEffect(
    () =>
      provideRequests(openCapture, async (task: IndexedTask, checked: boolean) => {
        return (await actions.writer.toggle(task, checked)) === 'saved'
      }),
    [actions, openCapture],
  )

  const state = useMemo<TasksState>(
    () => ({ actions, today, lastView, rememberView, openCapture }),
    [actions, today, lastView, rememberView, openCapture],
  )
  return (
    <TasksContext value={state}>
      {children}
      <Dialog open={captureOpen} onOpenChange={setCaptureOpen}>
        <DialogContent
          title={text.capture}
          hideTitle
          variant="palette"
          className="tasks-capture-dialog"
        >
          <CaptureField
            writer={actions.writer}
            today={today}
            autoFocus
            onCaptured={() => {
              setCaptureOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
    </TasksContext>
  )
}
