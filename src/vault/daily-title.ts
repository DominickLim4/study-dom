import type { VaultPath } from '@/platform/types'
import { isCalendarDate } from './dates'

// A daily note is named by its date ('daily/2026-12-07.md'), which is what its title is in the
// index (and what search finds). The screens that list notes say that date in words instead, the
// way the app writes dates elsewhere: 'Hoje, terça-feira, 8 de dezembro'. Only what is shown
// changes; the file, its links and its title in the index stay the date.

const DAILY = /^daily\/(\d{4}-\d{2}-\d{2})\.md$/iu

/** The date of a daily note, 'AAAA-MM-DD'; null for any other path. */
export function dailyNoteDate(path: VaultPath): string | null {
  const date = DAILY.exec(path)?.[1]
  return date !== undefined && isCalendarDate(date) ? date : null
}

// Dates are read as UTC days, so that the weekday never shifts with the time zone.
const weekdayDay = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const weekdayDayYear = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const dayMonth = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
})
const dayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

function utcDay(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

/** Days from `today` to `date` (both 'AAAA-MM-DD'): -1 is yesterday. */
function daysFrom(today: string, date: string): number {
  return Math.round((utcDay(date).getTime() - utcDay(today).getTime()) / 86_400_000)
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const sameYear = (a: string, b: string) => a.slice(0, 4) === b.slice(0, 4)

function dayTitle(date: string, today: string): string {
  const words = (sameYear(date, today) ? weekdayDay : weekdayDayYear).format(utcDay(date))
  const days = daysFrom(today, date)
  if (days === 0) return `Hoje, ${words}`
  if (days === -1) return `Ontem, ${words}`
  return capitalize(words)
}

function daySource(date: string, today: string): string {
  const days = daysFrom(today, date)
  if (days === 0) return 'Diário de hoje'
  if (days === -1) return 'Diário de ontem'
  return `Diário de ${(sameYear(date, today) ? dayMonth : dayMonthYear).format(utcDay(date))}`
}

/**
 * The title a note is listed by: a daily note's day in words ('Ontem, segunda-feira, 7 de
 * dezembro'; the year when it is not this year's), any other note its own title.
 */
export function shownNoteTitle(note: { path: VaultPath; title: string }, today: string): string {
  const date = dailyNoteDate(note.path)
  return date === null ? note.title : dayTitle(date, today)
}

/**
 * The note a task comes from, said under the task: a daily note as the diary of its day ('Diário
 * de ontem', 'Diário de 1 de dezembro'), so it is not read as the task's own date.
 */
export function shownNoteSource(note: { path: VaultPath; title: string }, today: string): string {
  const date = dailyNoteDate(note.path)
  return date === null ? note.title : daySource(date, today)
}
