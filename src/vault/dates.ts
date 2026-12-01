/** Calendar dates as the vault writes them: 'AAAA-MM-DD', always in local time, never UTC. */

const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/u

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

/** The calendar date of `date` in the local time zone, as 'AAAA-MM-DD'. */
export function localDate(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Whether `text` is exactly a date that exists: 'AAAA-MM-DD', year 0001 to 9999. */
export function isCalendarDate(text: string): boolean {
  const match = datePattern.exec(text)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}
