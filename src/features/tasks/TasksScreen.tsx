import { ListPlus } from 'lucide-react'
import type { Ref } from 'react'
import { Button, SegmentedControl } from '@/ui'
import { useTaskData } from './data'
import type { TaskActions } from './rows'
import { tasksStrings as text } from './strings'
import { TaskDataState, TaskView } from './TaskViews'
import { TASK_VIEWS, type TaskViewName } from './views'
import './tasks.css'

export interface TasksScreenProps {
  view: TaskViewName
  onViewChange: (view: TaskViewName) => void
  today: string
  actions: TaskActions
  headingRef?: Ref<HTMLHeadingElement>
  /** Opens the quick capture: the screen's primary action. */
  onCapture?: () => void
}

const viewOptions = TASK_VIEWS.map((value) => ({ value, label: text.views[value] }))

/** Tarefas: the tasks written in every note, by day or by note. */
export function TasksScreen({
  view,
  onViewChange,
  today,
  actions,
  headingRef,
  onCapture,
}: TasksScreenProps) {
  const { data, refresh } = useTaskData()

  return (
    <div className="tasks">
      <header className="tasks-header">
        <h1 ref={headingRef} tabIndex={-1}>
          {text.title}
        </h1>
        <div className="tasks-header-end">
          <SegmentedControl
            label={text.views.label}
            value={view}
            options={viewOptions}
            onValueChange={onViewChange}
            data-tour="tasks-views"
          />
          {onCapture === undefined ? null : (
            <Button
              variant="primary"
              icon={<ListPlus aria-hidden="true" />}
              aria-haspopup="dialog"
              data-tour="tasks-capture"
              onClick={onCapture}
            >
              {text.capture.title}
            </Button>
          )}
        </div>
      </header>

      <div className="tasks-body" data-view={view} data-tour="tasks-list">
        {data.status === 'ready' ? (
          <TaskView
            view={view}
            tasks={data.tasks}
            today={today}
            actions={actions}
            refresh={refresh}
          />
        ) : (
          <TaskDataState data={data} refresh={refresh} />
        )}
      </div>

      {data.status === 'ready' && data.tasks.length > 0 ? (
        <p className="tasks-hint">{text.hint}</p>
      ) : null}
    </div>
  )
}
