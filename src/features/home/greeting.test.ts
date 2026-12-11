import { describe, expect, it } from 'vitest'
import type { TaskFacts } from '@/vault'
import { backupReminder, daysBetween, greetingFact, salutation } from './greeting'

const at = (iso: string) => new Date(iso)
const today = '2026-12-01'
const none: TaskFacts = { today: 0, overdue: 0, open: 0, total: 0, nextDue: null }

describe('salutation', () => {
  it('follows the time of day', () => {
    expect(salutation(at('2026-12-01T04:59:00'))).toBe('Boa noite.')
    expect(salutation(at('2026-12-01T05:00:00'))).toBe('Bom dia.')
    expect(salutation(at('2026-12-01T11:59:00'))).toBe('Bom dia.')
    expect(salutation(at('2026-12-01T12:00:00'))).toBe('Boa tarde.')
    expect(salutation(at('2026-12-01T18:00:00'))).toBe('Boa noite.')
  })
})

describe('daysBetween', () => {
  it('counts calendar days, not 24-hour periods', () => {
    expect(daysBetween(at('2026-12-01T23:50:00'), at('2026-12-02T00:10:00'))).toBe(1)
    expect(daysBetween(at('2026-12-01T00:10:00'), at('2026-12-01T23:50:00'))).toBe(0)
    expect(daysBetween(at('2026-11-28T10:00:00'), at('2026-12-01T09:00:00'))).toBe(3)
  })
})

describe('greetingFact', () => {
  it('says nothing of tasks while Tarefas is hidden from the navigation', () => {
    expect(greetingFact({ files: 4, tasks: null, reviews: 3 }, today)).toBe('3 revisões para hoje.')
    expect(greetingFact({ files: 4, tasks: null, reviews: 0 }, today)).toBe('Nada vence hoje.')
  })

  it('states that nothing is kept yet', () => {
    expect(greetingFact({ files: 0, tasks: none }, today)).toBe(
      'Ainda não há nada guardado\u00a0aqui.',
    )
  })

  it('says when no note has a task', () => {
    expect(greetingFact({ files: 4, tasks: none }, today)).toBe(
      'Nenhuma tarefa escrita nas notas ainda.',
    )
  })

  it('says when every task is done', () => {
    expect(greetingFact({ files: 4, tasks: { ...none, total: 3 } }, today)).toBe(
      'Todas as tarefas das notas estão concluídas.',
    )
  })

  it('counts what is due today and what is late', () => {
    const counts = { today: 3, overdue: 1, open: 5, total: 7, nextDue: null }
    expect(greetingFact({ files: 2, tasks: counts }, today)).toBe(
      '3\u00a0tarefas para hoje, 1\u00a0atrasada.',
    )
    expect(greetingFact({ files: 2, tasks: { ...counts, today: 1, overdue: 0 } }, today)).toBe(
      '1\u00a0tarefa para hoje.',
    )
    expect(greetingFact({ files: 2, tasks: { ...counts, today: 2, overdue: 2 } }, today)).toBe(
      '2\u00a0tarefas para hoje, 2\u00a0atrasadas.',
    )
  })

  it('names the next date when nothing is due today', () => {
    const counts = { today: 0, overdue: 0, open: 2, total: 2 }
    expect(greetingFact({ files: 1, tasks: { ...counts, nextDue: '2026-12-02' } }, today)).toBe(
      'Nada vence hoje; a próxima tarefa vence amanhã.',
    )
    expect(greetingFact({ files: 1, tasks: { ...counts, nextDue: '2026-12-09' } }, today)).toBe(
      'Nada vence hoje; a próxima tarefa vence em 9 de dezembro.',
    )
    expect(greetingFact({ files: 1, tasks: { ...counts, nextDue: '2027-01-04' } }, today)).toBe(
      'Nada vence hoje; a próxima tarefa vence em 4 de janeiro de 2027.',
    )
  })

  it('counts the open tasks when none has a date', () => {
    expect(greetingFact({ files: 1, tasks: { ...none, open: 1, total: 2 } }, today)).toBe(
      'Nada vence hoje; 1\u00a0tarefa sem data nas notas.',
    )
    expect(greetingFact({ files: 1, tasks: { ...none, open: 1204, total: 1204 } }, today)).toBe(
      'Nada vence hoje; 1.204\u00a0tarefas sem data nas notas.',
    )
  })
})

describe('backupReminder', () => {
  const now = at('2026-12-01T21:00:00')

  it('reminds when the vault was never exported', () => {
    expect(backupReminder(null, now)).toEqual({ kind: 'never' })
  })

  it('stays quiet for a week, then counts the days', () => {
    expect(backupReminder(at('2026-12-01T08:00:00'), now)).toBeNull()
    expect(backupReminder(at('2026-11-24T08:00:00'), now)).toBeNull()
    expect(backupReminder(at('2026-11-23T23:00:00'), now)).toEqual({ kind: 'old', days: 8 })
  })
})

describe('greetingFact with reviews', () => {
  const counts: TaskFacts = { today: 3, overdue: 0, open: 5, total: 7, nextDue: null }

  it('adds the reviews of the day to the tasks', () => {
    expect(greetingFact({ files: 2, tasks: counts, reviews: 12 }, today)).toBe(
      '3\u00a0tarefas para hoje e 12\u00a0revisões.',
    )
    expect(greetingFact({ files: 2, tasks: { ...counts, overdue: 1 }, reviews: 1 }, today)).toBe(
      '3\u00a0tarefas para hoje, 1\u00a0atrasada, e 1\u00a0revisão.',
    )
  })

  it('states the reviews alone when no task is due today', () => {
    expect(greetingFact({ files: 2, tasks: none, reviews: 4 }, today)).toBe(
      '4\u00a0revisões para hoje.',
    )
    expect(
      greetingFact(
        { files: 2, tasks: { ...counts, today: 0, nextDue: '2026-12-02' }, reviews: 2 },
        today,
      ),
    ).toBe('2\u00a0revisões para hoje.')
  })

  it('says nothing about reviews when there are none', () => {
    expect(greetingFact({ files: 2, tasks: counts, reviews: 0 }, today)).toBe(
      '3\u00a0tarefas para hoje.',
    )
    expect(greetingFact({ files: 0, tasks: none, reviews: 3 }, today)).toBe(
      'Ainda não há nada guardado\u00a0aqui.',
    )
  })
})
