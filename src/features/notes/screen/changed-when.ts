// When a note changed, said as people say it, for the lists of the notes area.

const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
const fullDate = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** "agora", "há 5 minutos", "ontem", "há 3 dias"; a date past a month. */
export function changedWhen(mtime: number, now: number): string {
  const seconds = Math.round((mtime - now) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return relative.format(0, 'second')
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (abs < 30 * 86_400) return relative.format(Math.round(seconds / 86_400), 'day')
  return `em ${fullDate.format(mtime)}`
}
