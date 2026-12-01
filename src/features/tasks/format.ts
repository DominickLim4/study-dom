import { dateAt, daysFrom } from './views'

const weekdayDay = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' })
const dayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const longDay = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
const longDayYear = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' })

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A due date the way a row says it: relative near today, short further away. */
export function dueLabel(due: string, today: string): string {
  const days = daysFrom(today, due)
  if (days === 0) return 'Hoje'
  if (days === 1) return 'Amanhã'
  if (days === -1) return 'Ontem'
  const date = dateAt(due)
  if (days > 1 && days < 7) return capitalize(weekdayDay.format(date))
  if (due.slice(0, 4) !== today.slice(0, 4)) return dayMonthYear.format(date)
  return dayMonth.format(date)
}

/** How late an overdue task is, for the row: 'Atrasada há 3 dias'. */
export function overdueLabel(due: string, today: string): string {
  const days = daysFrom(due, today)
  return days === 1 ? 'Atrasada desde ontem' : `Atrasada há ${String(days)} dias`
}

/** The heading of a day in Próximas. */
export function dayHeading(date: string, today: string): string {
  const days = daysFrom(today, date)
  const value = dateAt(date)
  const long = date.slice(0, 4) === today.slice(0, 4) ? longDay : longDayYear
  if (days === 1) return `Amanhã, ${long.format(value)}`
  return capitalize(long.format(value))
}

/** The full date, for a tooltip. */
export function fullDateLabel(date: string): string {
  return capitalize(fullDate.format(dateAt(date)))
}
