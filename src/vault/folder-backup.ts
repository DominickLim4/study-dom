/**
 * The rules of the automatic copy into a folder the person chose: what a copy is called, which
 * files are ours to remove, and when the next copy is due. Pure; the folder itself is reached
 * through the platform.
 */

export type BackupFrequency = 'daily' | 'weekly'

/** How many copies stay in the folder; older ones that match the name are removed. */
export const BACKUP_KEEP = 10

const NAME = /^study-dom-(\d{4})-(\d{2})-(\d{2})\.zip$/

const pad = (value: number) => String(value).padStart(2, '0')

/** study-dom-YYYY-MM-DD.zip, on the local calendar day of `at`. */
export function backupFileName(at: Date): string {
  return `study-dom-${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.zip`
}

/**
 * Whether `name` is exactly a copy's name, with a real date: the only files the app may ever
 * remove from the folder. Anything else (an export, a renamed copy, a temporary file) is not ours.
 */
export function isBackupFileName(name: string): boolean {
  const match = NAME.exec(name)
  if (match === null) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

/**
 * The copies to remove so that BACKUP_KEEP stay, newest first by the date in the name. Only names
 * that match the pattern are considered, and `justWritten` is always kept.
 */
export function backupsToRemove(
  names: readonly string[],
  justWritten: string,
  keep: number = BACKUP_KEEP,
): string[] {
  const others = [...new Set(names)]
    .filter((name) => name !== justWritten && isBackupFileName(name))
    // The pattern is fixed-width, so the name sorts by its date.
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
  return others.slice(Math.max(0, keep - 1))
}

const dayNumber = (at: Date) =>
  Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000)

/**
 * Daily: due on a calendar day without a copy. Weekly: due seven calendar days after the last one.
 * Always due when there was no copy, or when the last one is dated after `now`.
 */
export function isBackupDue(
  lastCopyAt: Date | null,
  now: Date,
  frequency: BackupFrequency,
): boolean {
  if (lastCopyAt === null) return true
  const days = dayNumber(now) - dayNumber(lastCopyAt)
  if (days < 0) return true
  return frequency === 'daily' ? days >= 1 : days >= 7
}
