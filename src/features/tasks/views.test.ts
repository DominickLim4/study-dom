import { describe, expect, it } from 'vitest'
import type { IndexedTask } from '@/vault'
import { dayHeading, dueLabel, overdueLabel } from './format'
import {
  addDays,
  byNoteView,
  daysFrom,
  isTaskView,
  nextWeek,
  taskFacts,
  todayView,
  upcomingView,
  visibleWhileFolded,
} from './views'

const today = '2026-12-01'

function task(
  path: string,
  line: number,
  fields: Partial<Omit<IndexedTask, 'path' | 'line'>> = {},
): IndexedTask {
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
  return {
    path,
    line,
    raw: `- [ ] ${String(line)}`,
    checked: false,
    text: `${title} ${String(line)}`,
    depth: 0,
    title,
    stat: { size: 10, mtime: 1 },
    ...fields,
  }
}

const names = (tasks: { path: string; line: number }[]) =>
  tasks.map((each) => `${each.path}:${String(each.line)}`)

describe('Hoje', () => {
  it('keeps open tasks due today or earlier, overdue first, then by priority', () => {
    const tasks = [
      task('a.md', 0, { due: '2026-12-01' }),
      task('a.md', 1, { due: '2026-12-01', priority: 'high' }),
      task('a.md', 2, { due: '2026-11-30', priority: 'low' }),
      task('a.md', 3, { due: '2026-11-20' }),
      task('a.md', 4, { due: '2026-11-25', priority: 'high' }),
      task('a.md', 5, { due: '2026-12-02', priority: 'high' }),
      task('a.md', 6, { due: '2026-12-01', checked: true }),
      task('a.md', 7, { priority: 'high' }),
      task('b.md', 0, { due: '2026-12-01', priority: 'medium' }),
    ]
    const view = todayView(tasks, today)
    expect(names(view.map((entry) => entry.task))).toEqual([
      'a.md:4', // overdue, high
      'a.md:2', // overdue, low
      'a.md:3', // overdue, no priority
      'a.md:1', // today, high
      'b.md:0', // today, medium
      'a.md:0', // today, none
    ])
    expect(view.map((entry) => entry.overdue)).toEqual([true, true, true, false, false, false])
  })

  it('orders equal overdue priorities by the earlier date, then by place', () => {
    const view = todayView(
      [
        task('b.md', 0, { due: '2026-11-29' }),
        task('a.md', 9, { due: '2026-11-29' }),
        task('a.md', 1, { due: '2026-11-28' }),
      ],
      today,
    )
    expect(names(view.map((entry) => entry.task))).toEqual(['a.md:1', 'a.md:9', 'b.md:0'])
  })
})

describe('Próximas', () => {
  it('groups open tasks with a later date by day, then the undated ones', () => {
    const groups = upcomingView(
      [
        task('a.md', 0, { due: '2026-12-03' }),
        task('a.md', 1, { due: '2026-12-02', priority: 'low' }),
        task('a.md', 2, { due: '2026-12-02', priority: 'high' }),
        task('a.md', 3),
        task('b.md', 0, { priority: 'medium' }),
        task('a.md', 4, { due: '2026-12-01' }),
        task('a.md', 5, { due: '2026-11-01' }),
        task('a.md', 6, { due: '2026-12-05', checked: true }),
        task('a.md', 7, { checked: true }),
      ],
      today,
    )
    expect(groups.map((group) => group.date)).toEqual(['2026-12-02', '2026-12-03', null])
    expect(names(groups[0]?.tasks ?? [])).toEqual(['a.md:2', 'a.md:1'])
    expect(names(groups[2]?.tasks ?? [])).toEqual(['b.md:0', 'a.md:3'])
  })

  it('has no undated group when every open task has a date', () => {
    expect(upcomingView([task('a.md', 0, { due: '2026-12-09' })], today)).toEqual([
      { date: '2026-12-09', tasks: [task('a.md', 0, { due: '2026-12-09' })] },
    ])
    expect(upcomingView([], today)).toEqual([])
  })
})

describe('Por nota', () => {
  it('groups by note in the order of the text; notes with open tasks first, then by title', () => {
    const groups = byNoteView([
      task('z/Árvores.md', 2),
      task('z/Árvores.md', 0, { checked: true }),
      task('arquivo/Feito.md', 0, { checked: true }),
      task('b/Busca.md', 0),
      task('a/arvores 10.md', 0),
      task('a/arvores 9.md', 0),
    ])
    expect(groups.map((group) => group.title)).toEqual([
      'Árvores',
      'arvores 9',
      'arvores 10',
      'Busca',
      'Feito',
    ])
    const trees = groups.find((group) => group.path === 'z/Árvores.md')
    expect(names(trees?.tasks ?? [])).toEqual(['z/Árvores.md:0', 'z/Árvores.md:2'])
    expect([trees?.open, trees?.done]).toEqual([1, 1])
  })

  it('folds done tasks, but keeps a done parent of an open task', () => {
    const tasks = [
      task('a.md', 0, { checked: true }),
      task('a.md', 1, { depth: 1 }),
      task('a.md', 2, { checked: true }),
      task('a.md', 3, { checked: true, depth: 1 }),
      task('a.md', 4),
      task('a.md', 5, { checked: true, depth: 1 }),
      task('a.md', 6, { checked: true, depth: 2 }),
    ]
    expect(names(visibleWhileFolded(tasks))).toEqual(['a.md:0', 'a.md:1', 'a.md:4'])
  })
})

describe('facts and dates', () => {
  it('counts today, overdue, open and the next date', () => {
    expect(
      taskFacts(
        [
          task('a.md', 0, { due: '2026-11-30' }),
          task('a.md', 1, { due: '2026-12-01' }),
          task('a.md', 2, { due: '2026-12-09' }),
          task('a.md', 3, { due: '2026-12-04' }),
          task('a.md', 4, { due: '2026-12-02', checked: true }),
          task('a.md', 5),
        ],
        today,
      ),
    ).toEqual({ today: 2, overdue: 1, open: 5, total: 6, nextDue: '2026-12-04' })
    expect(taskFacts([], today)).toEqual({ today: 0, overdue: 0, open: 0, total: 0, nextDue: null })
  })

  it('does calendar arithmetic on local dates, across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(daysFrom('2026-12-01', '2027-01-01')).toBe(31)
    expect(daysFrom('2026-12-01', '2026-11-28')).toBe(-3)
  })

  it('takes next week as the coming Monday', () => {
    expect(nextWeek('2026-12-01')).toBe('2026-12-07') // a Tuesday
    expect(nextWeek('2026-12-06')).toBe('2026-12-07') // a Sunday
    expect(nextWeek('2026-12-07')).toBe('2026-12-14') // a Monday
  })

  it('labels dates relative to today', () => {
    expect(dueLabel('2026-12-01', today)).toBe('Hoje')
    expect(dueLabel('2026-12-02', today)).toBe('Amanhã')
    expect(dueLabel('2026-11-30', today)).toBe('Ontem')
    expect(dueLabel('2026-12-04', today)).toMatch(/^Sex/)
    expect(dueLabel('2026-12-20', today)).toMatch(/^20 de dez/)
    expect(dueLabel('2027-01-20', today)).toMatch(/2027/)
    expect(overdueLabel('2026-11-30', today)).toBe('Atrasada desde ontem')
    expect(overdueLabel('2026-11-28', today)).toBe('Atrasada há 3 dias')
    expect(dayHeading('2026-12-02', today)).toBe('Amanhã, quarta-feira, 2 de dezembro')
    expect(dayHeading('2026-12-09', today)).toBe('Quarta-feira, 9 de dezembro')
    expect(dayHeading('2027-01-04', today)).toMatch(/^Segunda-feira, 4 de janeiro de 2027/)
  })

  it('knows the view names', () => {
    expect(isTaskView('hoje')).toBe(true)
    expect(isTaskView('ontem')).toBe(false)
    expect(isTaskView(3)).toBe(false)
  })
})
