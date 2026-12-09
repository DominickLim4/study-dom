/** What the index knows about the tasks, counted for today. */
export interface TaskCounts {
  /** Open tasks due today or earlier. */
  today: number
  /** Of those, the ones due before today. */
  overdue: number
  /** Open tasks anywhere. */
  open: number
  /** Every task, done or not. */
  total: number
  /** The nearest date after today of an open task, 'AAAA-MM-DD'; null when none has one. */
  nextDue: string | null
}

export interface GreetingFacts {
  /** Files the person put in the vault. */
  files: number
  /** null: tasks are left out (Tarefas is hidden from the navigation). */
  tasks: TaskCounts | null
  /** Reviews to do today (due and new cards, problems to redo); 0 when none or not known. */
  reviews?: number
}

export function salutation(now: Date): string {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return 'Bom dia.'
  if (hour >= 12 && hour < 18) return 'Boa tarde.'
  return 'Boa noite.'
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Whole calendar days between two dates in local time; 0 for the same day. */
export function daysBetween(earlier: Date, later: Date): number {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / 86_400_000)
}

/** A local 'AAAA-MM-DD' as a date at noon. */
function dateOf(text: string): Date {
  const [year = 1970, month = 1, day = 1] = text.split('-').map(Number)
  const date = new Date(2000, month - 1, day, 12)
  date.setFullYear(year)
  return date
}

const count = new Intl.NumberFormat('pt-BR')
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })
const dayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** Binds a number to its noun, so a narrow line never breaks between them ("1 / revisão"). */
const NBSP = '\u00a0'

function tasks(value: number): string {
  return `${count.format(value)}${NBSP}${value === 1 ? 'tarefa' : 'tarefas'}`
}

function reviews(value: number): string {
  return `${count.format(value)}${NBSP}${value === 1 ? 'revisão' : 'revisões'}`
}

function when(date: string, today: string): string {
  const days = daysBetween(dateOf(today), dateOf(date))
  if (days === 1) return 'amanhã'
  const format = date.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear
  return `em ${format.format(dateOf(date))}`
}

/** Today's one fact, from the tasks in the notes and the review queue; nothing here is invented. */
export function greetingFact(facts: GreetingFacts, today: string): string {
  const { files, tasks: counts } = facts
  const due = facts.reviews ?? 0
  if (files === 0) return `Ainda não há nada guardado${NBSP}aqui.`
  if (counts === null) return due > 0 ? `${reviews(due)} para hoje.` : 'Nada vence hoje.'
  if (counts.today > 0) {
    const overdue =
      counts.overdue === 0
        ? ''
        : `, ${count.format(counts.overdue)}${NBSP}${counts.overdue === 1 ? 'atrasada' : 'atrasadas'}`
    if (due > 0) {
      return `${tasks(counts.today)} para hoje${overdue === '' ? '' : `${overdue},`} e ${reviews(due)}.`
    }
    return `${tasks(counts.today)} para hoje${overdue}.`
  }
  if (due > 0) return `${reviews(due)} para hoje.`
  if (counts.total === 0) return 'Nenhuma tarefa escrita nas notas ainda.'
  if (counts.open === 0) return 'Todas as tarefas das notas estão concluídas.'
  if (counts.nextDue !== null) {
    return `Nada vence hoje; a próxima tarefa vence ${when(counts.nextDue, today)}.`
  }
  return `Nada vence hoje; ${tasks(counts.open)} sem data nas notas.`
}

/** The age of the last export after which the Home reminds to make a copy. */
export const BACKUP_REMINDER_DAYS = 7

/**
 * Whether the Home should remind to export: never exported, or more than BACKUP_REMINDER_DAYS
 * calendar days ago. Null when the copy is recent enough to say nothing.
 */
export function backupReminder(
  lastExportAt: Date | null,
  now: Date,
): { kind: 'never' } | { kind: 'old'; days: number } | null {
  if (lastExportAt === null) return { kind: 'never' }
  const days = daysBetween(lastExportAt, now)
  return days > BACKUP_REMINDER_DAYS ? { kind: 'old', days } : null
}
