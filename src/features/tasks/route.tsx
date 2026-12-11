import { useEffect } from 'react'
import { usePane, type ScreenProps } from '@/kernel'
import { useTasks } from './context'
import { tasksPlace, type TasksLocation } from './places'
import { TasksScreen } from './TasksScreen'
import type { TaskViewName } from './views'

// Tarefas' screen as the shell loads it (on demand, from ./module): its three views are one
// screen, kept mounted from one to another (the keyboard stays on the view's button). Without a
// view in the address, the one used last on this device, put in the address in its place.

export function TasksRoute({ location, headingRef }: ScreenProps<TasksLocation>) {
  const { actions, today, lastView, rememberView, openCapture } = useTasks()
  const pane = usePane()
  const { view } = location

  useEffect(() => {
    if (view !== null) {
      if (view !== lastView && lastView !== undefined) rememberView(view)
      return
    }
    if (lastView === undefined) return
    pane.go(tasksPlace(lastView ?? 'hoje'), { replace: true })
  }, [view, lastView, rememberView, pane])

  return (
    <TasksScreen
      view={view ?? lastView ?? 'hoje'}
      onViewChange={(next: TaskViewName) => {
        pane.go(tasksPlace(next))
      }}
      today={today}
      actions={actions}
      headingRef={headingRef}
      onCapture={openCapture}
    />
  )
}
