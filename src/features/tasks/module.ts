import { ListChecks, ListPlus } from 'lucide-react'
import { contribute, dayTasksSlot, defineModule, go, type AnyModule } from '@/kernel'
import { taskFacts } from '@/vault'
import { DayCapture, DayList } from './day'
import { tasksLabels as text } from './labels'
import { TASKS_ID, formatTasks, parseTasks, tasksPlace, type TasksLocation } from './places'
import { TasksProvider } from './provider'
import { openCapture, toggleTask } from './requests'

// Tarefas (the tasks written in every note) as the app sees it before its screen is loaded: where
// it lives in the address bar, its commands, its place in the navigation with its count, in
// "Novo", in the opening and in the menu bar, its guide, the provider that keeps the writer and the
// quick capture, and the day's tasks Início draws. The screen comes on demand from ./route; this
// file never imports it, nor ./TasksScreen nor the menu.

export { TASKS_ID, type TasksLocation } from './places'

export const tasksModule: AnyModule = defineModule<TasksLocation>({
  id: TASKS_ID,
  label: text.name,
  route: {
    location: {
      parse: parseTasks,
      format: formatTasks,
      // The three views are one screen: it stays mounted from one to another.
      screen: () => ({ view: null }),
      // Its guide starts on any view ('#/tasks' alone is replaced by one at once).
      startsTour: () => true,
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.TasksRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
  },
  provider: { Provider: TasksProvider },
  nav: {
    group: 'today',
    order: 20,
    icon: ListChecks,
    opening: { order: 60, text: text.opening },
    // Open tasks due today or earlier: the number Início states.
    count: {
      read: ({ index }, today) => index.tasks().then((tasks) => taskFacts(tasks, today).today),
      spoken: text.countSpoken,
      anywhere: true,
    },
  },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.tasks',
      title: text.goTasks,
      group: 'navigation',
      area: true,
      keywords: ['tarefas', 'tasks', 'todo', 'hoje', 'pendencias'],
      run: () => {
        go(tasksPlace())
      },
    },
    {
      id: 'tasks.capture',
      title: text.capture,
      area: true,
      keywords: ['anotar', 'nova tarefa', 'capturar', 'todo', 'task', 'adicionar'],
      run: openCapture,
    },
  ],
  create: [
    {
      command: 'tasks.capture',
      label: text.newItem,
      section: 0,
      order: 30,
      icon: ListPlus,
      thing: text.thing,
    },
  ],
  // Its guide keeps the id 'tasks': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.list, target: 'tasks-list' },
      { ...text.tour.views, target: 'tasks-views' },
      { ...text.tour.capture, target: 'tasks-capture' },
      { ...text.tour.keyboard, target: null },
    ],
  },
  slots: [
    contribute(dayTasksSlot, 'today', {
      Capture: DayCapture,
      List: DayList,
      all: tasksPlace('hoje'),
      toggle: toggleTask,
    }),
  ],
})
