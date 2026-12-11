import type { IndexedTask } from './indexer/types'

/** What the index knows of the tasks, counted for a day (Início, the navigation, the menu bar). */
export interface TaskFacts {
  /** Open tasks due today or earlier. */
  today: number
  /** Of those, the ones due before today. */
  overdue: number
  /** Open tasks anywhere. */
  open: number
  /** Every task, done or not. */
  total: number
  /** The nearest date after today of an open task; null when none has one. */
  nextDue: string | null
}

export function taskFacts(tasks: readonly IndexedTask[], today: string): TaskFacts {
  let due = 0
  let overdue = 0
  let open = 0
  let nextDue: string | null = null
  for (const task of tasks) {
    if (task.checked) continue
    open++
    if (task.due === undefined) continue
    if (task.due <= today) {
      due++
      if (task.due < today) overdue++
    } else if (nextDue === null || task.due < nextDue) {
      nextDue = task.due
    }
  }
  return { today: due, overdue, open, total: tasks.length, nextDue }
}
