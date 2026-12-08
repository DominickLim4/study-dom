import { useState } from 'react'
import { Button, EmptyState, Spinner, TaskGroup, TaskRow, TaskScope } from '@/ui'
import { shownNoteSource, type IndexedTask } from '@/vault'
import type { TaskData } from './data'
import { dayHeading } from './format'
import { useTaskRows, type RowOptions, type TaskActions } from './rows'
import { tasksStrings as text } from './strings'
import { byNoteView, todayView, upcomingView, visibleWhileFolded, type TaskViewName } from './views'

interface ViewProps {
  tasks: readonly IndexedTask[]
  today: string
  actions: TaskActions
  refresh: () => void
}

type RowsOf = ReturnType<typeof useTaskRows>['rowProps']

function Row({
  rowProps,
  task,
  options,
}: {
  rowProps: RowsOf
  task: IndexedTask
  options?: RowOptions
}) {
  const { key, ...props } = rowProps(task, options)
  return <TaskRow key={key} {...props} />
}

/** Hoje: the overdue first, marked, then what is due today. */
export function TodayList({
  tasks: source,
  today,
  actions,
  refresh,
  headingLevel = 2,
}: ViewProps & { headingLevel?: 2 | 3 }) {
  const { tasks, rowProps } = useTaskRows(source, today, actions, refresh)
  const list = todayView(tasks, today)
  if (list.length === 0) return <EmptyState>{text.states.nothingToday}</EmptyState>
  const overdue = list.filter((entry) => entry.overdue)
  const due = list.filter((entry) => !entry.overdue)
  return (
    <TaskScope>
      {overdue.length === 0 ? null : (
        <TaskGroup
          title={text.sections.overdue}
          aside={text.counts.tasks(overdue.length)}
          tone="attention"
          headingLevel={headingLevel}
        >
          {overdue.map(({ task }) => (
            <Row
              key={`${task.path}\n${String(task.line)}`}
              rowProps={rowProps}
              task={task}
              options={{ source: true }}
            />
          ))}
        </TaskGroup>
      )}
      {due.length === 0 ? null : (
        <TaskGroup
          title={text.sections.today}
          aside={text.counts.tasks(due.length)}
          headingLevel={headingLevel}
        >
          {due.map(({ task }) => (
            <Row
              key={`${task.path}\n${String(task.line)}`}
              rowProps={rowProps}
              task={task}
              options={{ source: true, groupDate: today }}
            />
          ))}
        </TaskGroup>
      )}
    </TaskScope>
  )
}

/** Próximas: one group per day after today, then the tasks without a date. */
function UpcomingList({ tasks: source, today, actions, refresh }: ViewProps) {
  const { tasks, rowProps } = useTaskRows(source, today, actions, refresh)
  const groups = upcomingView(tasks, today)
  if (groups.length === 0) return <EmptyState>{text.states.nothingUpcoming}</EmptyState>
  return (
    <TaskScope>
      {groups.map((group) => (
        <TaskGroup
          key={group.date ?? ''}
          title={group.date === null ? text.sections.undated : dayHeading(group.date, today)}
          aside={text.counts.tasks(group.tasks.length)}
        >
          {group.tasks.map((task) => (
            <Row
              key={`${task.path}\n${String(task.line)}`}
              rowProps={rowProps}
              task={task}
              options={{ source: true, ...(group.date === null ? {} : { groupDate: group.date }) }}
            />
          ))}
        </TaskGroup>
      ))}
    </TaskScope>
  )
}

/** Por nota: every task under its note, nested as written; done tasks folded per note. */
function ByNoteList({ tasks: source, today, actions, refresh }: ViewProps) {
  const { tasks, rowProps } = useTaskRows(source, today, actions, refresh)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const groups = byNoteView(tasks)
  return (
    <TaskScope>
      {groups.map((group) => {
        const open = unfolded.has(group.path)
        const shown = open ? group.tasks : visibleWhileFolded(group.tasks)
        const hidden = group.tasks.length - shown.length
        return (
          <TaskGroup
            key={group.path}
            title={
              <a
                className="tasks-note-link"
                href={actions.noteHref(group.path)}
                title={text.row.openNote(shownNoteSource(group, today))}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
                  event.preventDefault()
                  actions.openNote(group.path)
                }}
              >
                {shownNoteSource(group, today)}
              </a>
            }
            aside={text.counts.open(group.open)}
            footer={
              group.done === 0 || (!open && hidden === 0) ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="tasks-fold"
                  aria-expanded={open}
                  onClick={() => {
                    setUnfolded((previous) => {
                      const next = new Set(previous)
                      if (open) next.delete(group.path)
                      else next.add(group.path)
                      return next
                    })
                  }}
                >
                  {open ? text.folded.hide(group.done) : text.folded.show(hidden)}
                </Button>
              )
            }
          >
            {shown.map((task) => (
              <Row
                key={`${task.path}\n${String(task.line)}`}
                rowProps={rowProps}
                task={task}
                options={{ depth: task.depth }}
              />
            ))}
          </TaskGroup>
        )
      })}
    </TaskScope>
  )
}

export interface TaskStateProps {
  data: TaskData
  refresh: () => void
}

/** Loading, first indexing and failure, shared by the views and the Home. */
export function TaskDataState({ data, refresh }: TaskStateProps) {
  switch (data.status) {
    case 'loading':
      return (
        <p className="tasks-state" role="status">
          <Spinner size={14} label={null} />
          {text.states.loading}
        </p>
      )
    case 'building':
      return (
        <p className="tasks-state" role="status">
          <Spinner size={14} label={null} />
          {text.states.building}
        </p>
      )
    case 'error':
      return (
        <EmptyState
          action={
            <Button size="sm" onClick={refresh}>
              {text.states.retry}
            </Button>
          }
        >
          {text.states.error}
        </EmptyState>
      )
    case 'ready':
      return null
  }
}

/** No task anywhere in the vault: the fact, and how to write one. */
export function NoTasks() {
  return (
    <div className="tasks-none">
      <EmptyState>{text.states.none}</EmptyState>
      <p className="tasks-howto">{text.states.howTo}</p>
    </div>
  )
}

export function TaskView({ view, ...props }: ViewProps & { view: TaskViewName }) {
  if (props.tasks.length === 0) return <NoTasks />
  switch (view) {
    case 'hoje':
      return <TodayList {...props} />
    case 'proximas':
      return <UpcomingList {...props} />
    case 'por-nota':
      return <ByNoteList {...props} />
  }
}

/** The Home's list: today's tasks, tickable in place, or the state that stands for them. */
export function HomeTodayTasks({
  data,
  refresh,
  today,
  actions,
}: TaskStateProps & { today: string; actions: TaskActions }) {
  if (data.status !== 'ready') return <TaskDataState data={data} refresh={refresh} />
  if (data.tasks.length === 0) return <NoTasks />
  return (
    <TodayList
      tasks={data.tasks}
      today={today}
      actions={actions}
      refresh={refresh}
      headingLevel={3}
    />
  )
}
