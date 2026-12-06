import type { IndexedReading, ReadingStatus } from '@/vault'

// The reading queue as the screen shows it: one shelf per state, what is being read first.

export interface ReadingShelf {
  status: ReadingStatus
  items: IndexedReading[]
}

/** The shelves in the order they are shown. */
export const SHELF_ORDER: readonly ReadingStatus[] = ['lendo', 'quero', 'lido']

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Newest added first (a reading without a day goes last), then by title as a person reads it. */
function compare(a: IndexedReading, b: IndexedReading): number {
  const added = (b.added ?? '').localeCompare(a.added ?? '')
  return added !== 0 ? added : collator.compare(a.title, b.title)
}

/** Every shelf, empty ones included, each sorted (see compare). */
export function readingShelves(readings: readonly IndexedReading[]): ReadingShelf[] {
  return SHELF_ORDER.map((status) => ({
    status,
    items: readings.filter((reading) => reading.status === status).sort(compare),
  }))
}

/** The state a reading moves on to with its one quick action; null once it is read. */
export function nextStatus(status: ReadingStatus): 'lendo' | 'lido' | null {
  if (status === 'quero') return 'lendo'
  if (status === 'lendo') return 'lido'
  return null
}
