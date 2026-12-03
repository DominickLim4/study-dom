import { describe, expect, it } from 'vitest'
import type { IndexedTask } from '@/vault'
import { findTask, taskChoices } from './AttentionStrip'
import { timeBarView } from './AttentionWork'

const MIN = 60_000

function task(line: number, text: string, extra: Partial<IndexedTask> = {}): IndexedTask {
  return {
    path: 'notes/Plano.md',
    title: 'Plano',
    stat: { size: 1, mtimeMs: 1 },
    line,
    raw: `- [ ] ${text}`,
    checked: false,
    text,
    depth: 0,
    ...extra,
  } as IndexedTask
}

describe('the step strip', () => {
  it('offers today’s open tasks, oldest date first, and every open task for search', () => {
    const tasks = [
      task(0, 'Hoje', { due: '2026-12-03' }),
      task(1, 'Atrasada', { due: '2026-12-01' }),
      task(2, 'Amanhã', { due: '2026-12-04' }),
      task(3, 'Feita', { due: '2026-12-03', checked: true }),
      task(4, 'Sem data'),
    ]
    const choices = taskChoices(tasks, '2026-12-03')
    if (choices.status !== 'ready') throw new Error('expected tasks')
    expect(choices.today.map((option) => option.text)).toEqual(['Atrasada', 'Hoje'])
    expect(choices.today[0]?.overdue).toBe(true)
    expect(choices.open).toHaveLength(4)
    expect(taskChoices(null, '2026-12-03')).toEqual({ status: 'loading' })
  })

  it('finds a step’s task again by its line text, nearest first', () => {
    const tasks = [task(2, 'Ler'), task(9, 'Ler'), task(5, 'Outra')]
    const source = {
      kind: 'task',
      path: 'notes/Plano.md',
      line: 8,
      raw: '- [ ] Ler',
      title: 'Plano',
    } as const
    expect(findTask(tasks, source)?.line).toBe(9)
    expect(findTask(tasks, { ...source, raw: '- [ ] Sumiu' })).toBeNull()
  })

  it('empties the bar with the session, by the minute under reduced motion', () => {
    const running = {
      elapsedMs: 15 * MIN,
      remainingMs: 10 * MIN,
      plannedMs: 25 * MIN,
      countUp: false,
      paused: false,
    }
    expect(timeBarView(running, null, 0, false)).toEqual({
      fill: 0.4,
      words: 'faltam 10 min',
      paused: false,
    })
    const late = { ...running, remainingMs: 9.5 * MIN }
    expect(timeBarView(late, null, 0, true).fill).toBeCloseTo(10 / 25)
    expect(timeBarView({ ...running, remainingMs: 30_000 }, null, 0, false).words).toBe(
      'último minuto',
    )
    expect(timeBarView({ ...running, paused: true }, null, 0, false).words).toBe('Foco pausado')
    const up = { ...running, countUp: true, elapsedMs: 75 * MIN }
    expect(timeBarView(up, null, 0, false)).toMatchObject({ fill: 0.25, words: '75 min contados' })
    expect(timeBarView(null, { kind: 'step', at: 0 }, 12 * MIN, false)).toEqual({
      fill: null,
      words: 'Neste passo há 12 min',
      paused: false,
    })
    expect(timeBarView(null, { kind: 'page', at: 0 }, 10_000, false).words).toBe('Aberto agora')
    expect(timeBarView(null, null, 0, false).words).toBeNull()
  })
})
