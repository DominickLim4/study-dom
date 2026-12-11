import type { ModuleMenu } from '@/kernel'
import { withMeta } from '@/ui/menu-bar-entries'
import { localDate, taskFacts } from '@/vault'
import type { TasksLocation } from './places'
import { TASK_VIEWS, type TaskViewName } from './views'

// Tarefas' menu in the menu bar: its three views, each with how many tasks (or notes) it shows.
// Read in the background from the vault's index, again after a change in any note (a task is
// written anywhere), so this file loads when the bar is shown, never with ./module.

const number = (n: number) => n.toLocaleString('pt-BR')

/** The views, with their numbers as said. */
const text = {
  views: { hoje: 'Hoje', proximas: 'Próximas', 'por-nota': 'Por nota' } satisfies Record<
    TaskViewName,
    string
  >,
  spoken: {
    hoje: (n: number) => `Hoje, ${number(n)} ${n === 1 ? 'tarefa' : 'tarefas'}`,
    proximas: (n: number) => `Próximas, ${number(n)} ${n === 1 ? 'tarefa' : 'tarefas'}`,
    'por-nota': (n: number) =>
      `Por nota, ${number(n)} ${n === 1 ? 'nota com tarefas' : 'notas com tarefas'}`,
  } satisfies Record<TaskViewName, (n: number) => string>,
}

/** What the menu shows beside each view. */
export interface TasksSummary {
  today: number
  upcoming: number
  /** Notes with open tasks. */
  notes: number
}

export const menu: ModuleMenu<TasksLocation, TasksSummary> = {
  read: async ({ index }) => {
    const tasks = await index.tasks()
    const facts = taskFacts(tasks, localDate(new Date()))
    const notes = new Set(tasks.filter((task) => !task.checked).map((task) => task.path))
    return { today: facts.today, upcoming: facts.open - facts.today, notes: notes.size }
  },
  anywhere: true,
  entries: (context, summary) => {
    const counts = {
      hoje: summary?.today ?? null,
      proximas: summary?.upcoming ?? null,
      'por-nota': summary?.notes ?? null,
    }
    return TASK_VIEWS.map((view) => {
      const count = counts[view]
      const item = context.item(`tasks-${view}`, text.views[view], { view })
      return count === null ? item : withMeta(item, number(count), text.spoken[view](count))
    })
  },
}
