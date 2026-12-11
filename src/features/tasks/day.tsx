import { CaptureField } from './CaptureField'
import { useTasks } from './context'
import { useTaskData } from './data'
import { HomeTodayTasks } from './TaskViews'
import './tasks.css'

// The day's tasks as Início draws them, inside the shell and below Tarefas' provider: the capture
// field (due today) and today's tasks, tickable in place. The first load carries them on purpose:
// Início is the first screen, and a block that arrived later would blink.

/** The capture field of Início: a task written here is due today. */
export function DayCapture() {
  const { actions, today } = useTasks()
  return <CaptureField writer={actions.writer} today={today} defaultDate="today" compact />
}

/** Today's tasks on Início, or the state standing for them. */
export function DayList() {
  const { actions, today } = useTasks()
  const { data, refresh } = useTaskData()
  return <HomeTodayTasks data={data} refresh={refresh} today={today} actions={actions} />
}
