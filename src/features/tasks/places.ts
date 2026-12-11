import type { Place } from '@/kernel'
import { isTaskView, type TaskViewName } from './views'

// Where Tarefas sends the person, as places, and how its addresses read below '#/tasks': one of
// its three views ('/hoje', '/proximas', '/por-nota'), or none, which is the view used last on this
// device. Light: the first load carries it.

export const TASKS_ID = 'tasks'

/** Where Tarefas is shown: one of its views; null for the one used last on this device. */
export interface TasksLocation {
  view: TaskViewName | null
}

/** Never throws: anything but one segment that names a view is the view used last. */
export function parseTasks(path: readonly string[]): TasksLocation {
  const [view] = path
  return path.length === 1 && isTaskView(view) ? { view } : { view: null }
}

export function formatTasks(location: TasksLocation): { path: string[]; query: string } {
  return { path: location.view === null ? [] : [location.view], query: '' }
}

/** Tarefas at a view, or at the one used last on this device. */
export function tasksPlace(view: TaskViewName | null = null): Place {
  return { name: 'module', module: TASKS_ID, path: view === null ? [] : [view] }
}
