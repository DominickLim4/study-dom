import { createContext, useContext } from 'react'
import type { TaskActions } from './rows'
import type { TaskViewName } from './views'

// What Tarefas' provider gives its screen and the day's tasks drawn on Início.

export interface TasksState {
  actions: TaskActions
  /** Today's local date, 'AAAA-MM-DD'; follows midnight. */
  today: string
  /** The view used last on this device; undefined until read. */
  lastView: TaskViewName | null | undefined
  rememberView: (view: TaskViewName) => void
  /** Opens the quick capture. */
  openCapture: () => void
}

export const TasksContext = createContext<TasksState | null>(null)

export function useTasks(): TasksState {
  const state = useContext(TasksContext)
  if (state === null) throw new Error('useTasks needs the TasksProvider above it')
  return state
}
