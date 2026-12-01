export interface GreetingFacts {
  /** Files the person put in the vault (the app's own metadata does not count). */
  contentFiles: number
  lastExportAt: Date | null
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

function contents(files: number): string {
  if (files === 0) return 'O vault está vazio'
  const count = new Intl.NumberFormat('pt-BR').format(files)
  return `O vault tem ${count} ${files === 1 ? 'arquivo' : 'arquivos'}`
}

function backup(lastExportAt: Date | null, now: Date): string {
  if (lastExportAt === null) return 'nunca foi exportado'
  const days = daysBetween(lastExportAt, now)
  if (days <= 0) return 'foi exportado hoje'
  if (days === 1) return 'foi exportado ontem'
  return `foi exportado há ${String(days)} dias`
}

/** Today's one fact, from the data: what the vault holds and how old its last copy is. */
export function greetingFact(facts: GreetingFacts, now: Date): string {
  return `${contents(facts.contentFiles)} e ${backup(facts.lastExportAt, now)}.`
}
