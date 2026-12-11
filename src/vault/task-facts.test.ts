import { describe, expect, it } from 'vitest'
import type { IndexedTask } from './indexer/types'
import { taskFacts } from './task-facts'

const today = '2026-12-01'

function task(line: number, fields: Partial<IndexedTask> = {}): IndexedTask {
  return {
    path: 'a.md',
    line,
    raw: `- [ ] ${String(line)}`,
    checked: false,
    text: `a ${String(line)}`,
    depth: 0,
    title: 'a',
    stat: { size: 10, mtime: 1 },
    ...fields,
  }
}

describe('task facts', () => {
  it('counts today, overdue, open and the next date', () => {
    expect(
      taskFacts(
        [
          task(0, { due: '2026-11-30' }),
          task(1, { due: '2026-12-01' }),
          task(2, { due: '2026-12-09' }),
          task(3, { due: '2026-12-04' }),
          task(4, { due: '2026-12-02', checked: true }),
          task(5),
        ],
        today,
      ),
    ).toEqual({ today: 2, overdue: 1, open: 5, total: 6, nextDue: '2026-12-04' })
    expect(taskFacts([], today)).toEqual({ today: 0, overdue: 0, open: 0, total: 0, nextDue: null })
  })
})
