import { dayTasksSlot, useModules, type DayTasks } from '@/kernel'

/** The key of the day's tasks in their slot: the block of Início they fill. */
const KEY = 'today'

/** The day's tasks a module gives (Início's "Para hoje", the strip's tick); null without one. */
export function useDayTasks(): DayTasks | null {
  return useModules().slot(dayTasksSlot).get(KEY)?.value ?? null
}
