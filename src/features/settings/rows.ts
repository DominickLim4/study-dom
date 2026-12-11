import type { ReactNode } from 'react'
import type { SettingsSection } from './sections'

// Rows that modules add to a section of Configurações, and the order a section draws its rows in:
// its own rows sit at 10, 20, 30…, and a module's row goes where its order puts it.

/** A row from outside the settings feature, ready to draw: title and line beside its control. */
export interface SettingsExtraRow {
  /** Unique among the extra rows ('<module>:<row>'). */
  key: string
  section: SettingsSection
  order: number
  title: string
  text: string
  /** The control inside the row's panel. */
  content: ReactNode
}

export interface OrderedRow {
  key: string
  order: number
  node: ReactNode
}

/** The section's own rows and the extra ones, by order; on a tie the section's own come first, then by key. */
export function orderedRows(
  own: readonly OrderedRow[],
  extra: readonly OrderedRow[],
): readonly OrderedRow[] {
  const ranked = [
    ...own.map((row, index) => ({ row, own: 0, index })),
    ...extra.map((row, index) => ({ row, own: 1, index })),
  ]
  ranked.sort(
    (a, b) =>
      a.row.order - b.row.order ||
      a.own - b.own ||
      // The section's own rows keep the order they were given; extra rows go by key.
      (a.own === 0 ? a.index - b.index : compareKeys(a.row.key, b.row.key)),
  )
  return ranked.map(({ row }) => row)
}

function compareKeys(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}
