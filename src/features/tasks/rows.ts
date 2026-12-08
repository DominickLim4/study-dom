import { useCallback, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { shownNoteSource, type IndexedTask, type TaskMetaPatch, type TaskPriority } from '@/vault'
import type { TaskMenuGroup, TaskRowProps } from '@/ui'
import { dueLabel, fullDateLabel, overdueLabel } from './format'
import { tasksStrings as text } from './strings'
import { addDays, nextWeek, taskKey } from './views'
import type { TaskOutcome, TaskWriter } from './writes'

/** What a task list needs from the app to write and to open notes. */
export interface TaskActions {
  writer: TaskWriter
  /** Opens a note; with `taskLine`, at the task written on that line of its body. */
  openNote: (path: VaultPath, taskLine?: number) => void
  noteHref: (path: VaultPath) => string
}

/** What the row shows before the write lands; dropped when the index reads the note again. */
interface Override {
  checked?: boolean
  due?: string | null
  priority?: TaskPriority | null
  busy: boolean
}

function withMeta(task: IndexedTask, override: Override | undefined): IndexedTask {
  if (override === undefined || (override.due === undefined && override.priority === undefined)) {
    return task
  }
  const next: IndexedTask = { ...task }
  if (override.due !== undefined) {
    if (override.due === null) delete next.due
    else next.due = override.due
  }
  if (override.priority !== undefined) {
    if (override.priority === null) delete next.priority
    else next.priority = override.priority
  }
  return next
}

export interface RowOptions {
  /** Show the note it comes from (left out where the group already names it). */
  source?: boolean
  /** The date the group already names ("Vence hoje", a day of Próximas): the row leaves it out. */
  groupDate?: string
  depth?: number
}

/**
 * Task rows that answer at once: a tick or a new date shows before the write ends, and is taken
 * back if the write does not land. `tasks` is what the views group (with the new dates and
 * priorities applied); `rowProps` turns one of them into a row.
 */
export function useTaskRows(
  source: readonly IndexedTask[],
  today: string,
  actions: TaskActions,
  refresh: () => void,
) {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Override>>(new Map())
  const [seen, setSeen] = useState(source)
  // New data from the index: what it says now replaces the shown guesses, except writes under way.
  if (seen !== source) {
    setSeen(source)
    setOverrides((previous) => new Map([...previous].filter(([, value]) => value.busy)))
  }

  const originals = useMemo(() => new Map(source.map((task) => [taskKey(task), task])), [source])
  const tasks = useMemo(
    () => source.map((task) => withMeta(task, overrides.get(taskKey(task)))),
    [source, overrides],
  )

  const run = useCallback(
    (task: IndexedTask, change: Omit<Override, 'busy'>, write: () => Promise<TaskOutcome>) => {
      const key = taskKey(task)
      setOverrides((previous) => new Map(previous).set(key, { ...change, busy: true }))
      void write().then((outcome) => {
        setOverrides((previous) => {
          const next = new Map(previous)
          if (outcome === 'saved') next.set(key, { ...change, busy: false })
          else next.delete(key)
          return next
        })
        if (outcome === 'stale' || outcome === 'missing') refresh()
      })
    },
    [refresh],
  )

  const rowProps = useCallback(
    (shown: IndexedTask, options: RowOptions = {}): TaskRowProps & { key: string } => {
      const key = taskKey(shown)
      const task = originals.get(key) ?? shown
      const override = overrides.get(key)
      const busy = override?.busy === true
      const checked = override?.checked ?? task.checked
      const words = shown.text.trim() === '' ? text.row.untitled : shown.text
      const source = shownNoteSource(task, today)
      const setMeta = (patch: TaskMetaPatch) => {
        if (busy) return
        run(task, patch, () => actions.writer.setMeta(task, patch))
      }
      const tomorrow = addDays(today, 1)
      const week = nextWeek(today)
      const menu: TaskMenuGroup[] = [
        {
          label: text.menu.date,
          items: [
            {
              label: text.menu.today,
              key: 'h',
              current: shown.due === today,
              run: () => {
                setMeta({ due: today })
              },
            },
            {
              label: text.menu.tomorrow,
              key: 'a',
              current: shown.due === tomorrow,
              run: () => {
                setMeta({ due: tomorrow })
              },
            },
            {
              label: text.menu.nextWeek,
              key: 's',
              current: shown.due === week,
              run: () => {
                setMeta({ due: week })
              },
            },
            {
              label: text.menu.noDate,
              key: 'n',
              current: shown.due === undefined,
              run: () => {
                setMeta({ due: null })
              },
            },
          ],
        },
        {
          label: text.menu.priority,
          items: [
            {
              label: text.menu.high,
              key: '1',
              current: shown.priority === 'high',
              run: () => {
                setMeta({ priority: 'high' })
              },
            },
            {
              label: text.menu.medium,
              key: '2',
              current: shown.priority === 'medium',
              run: () => {
                setMeta({ priority: 'medium' })
              },
            },
            {
              label: text.menu.low,
              key: '3',
              current: shown.priority === 'low',
              run: () => {
                setMeta({ priority: 'low' })
              },
            },
            {
              label: text.menu.noPriority,
              key: '0',
              current: shown.priority === undefined,
              run: () => {
                setMeta({ priority: null })
              },
            },
          ],
        },
        {
          label: source,
          items: [
            {
              label: text.menu.open,
              run: () => {
                actions.openNote(task.path, task.line)
              },
            },
          ],
        },
      ]
      return {
        key,
        text: words,
        checked,
        depth: options.depth ?? 0,
        busy,
        ...(shown.due === undefined || shown.due === options.groupDate
          ? {}
          : {
              due: {
                label:
                  !checked && shown.due < today
                    ? overdueLabel(shown.due, today)
                    : dueLabel(shown.due, today),
                overdue: !checked && shown.due < today,
                title: fullDateLabel(shown.due),
              },
            }),
        ...(shown.priority === undefined
          ? {}
          : { priority: { label: text.row.priority[shown.priority], level: shown.priority } }),
        ...(options.source === true
          ? {
              source: {
                label: source,
                href: actions.noteHref(task.path),
                title: text.row.openNote(source),
                onOpen: () => {
                  actions.openNote(task.path, task.line)
                },
              },
            }
          : {}),
        onToggle: (next) => {
          if (busy) return
          run(task, { checked: next }, () => actions.writer.toggle(task, next))
        },
        onOpen: () => {
          actions.openNote(task.path, task.line)
        },
        menuLabel: text.row.actions(words),
        menu,
      }
    },
    [actions, originals, overrides, run, today],
  )

  return { tasks, rowProps }
}
