import { useMemo } from 'react'
import { useIndexData } from '@/session'
import type { StudyActivity, StudyTotals, VaultIndex } from '@/vault'
import { Spinner } from '@/ui'
import { profileStrings } from './strings'

// Progresso, moved here from Início: today, this week and all time, in plain numbers, read from
// the log as Início's retention line reads it.

const text = profileStrings.progress
const num = new Intl.NumberFormat('pt-BR')
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const ROWS: readonly { key: keyof StudyTotals; label: string }[] = [
  { key: 'focusMinutes', label: text.rows.focusMinutes },
  { key: 'attempts', label: text.rows.attempts },
  { key: 'problemsSolved', label: text.rows.problemsSolved },
  { key: 'reviews', label: text.rows.reviews },
  { key: 'lessonsDone', label: text.rows.lessonsDone },
  { key: 'notesStudied', label: text.rows.notesStudied },
]

/** The table, read again when the app writes to the log (`logVersion`). */
export function Progress({ logVersion }: { logVersion: number }) {
  const read = useMemo(
    () =>
      (index: VaultIndex): Promise<StudyActivity> =>
        index.activity(new Date().toISOString(), TIME_ZONE),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logVersion],
  )
  const activity = useIndexData(read)
  if (activity.status === 'error') return <p className="pf-error">{text.failed}</p>
  if (activity.status !== 'ready') {
    return (
      <p className="pf-quiet pf-state" role="status">
        <Spinner size={14} label={null} />
        {text.loading}
      </p>
    )
  }
  return <ProgressTable activity={activity.value} />
}

/** Progresso: today, this week and all time, in plain numbers. */
export function ProgressTable({ activity }: { activity: StudyActivity }) {
  const { today, week, all } = activity.totals
  return (
    <table className="pf-progress">
      <thead>
        <tr>
          <th scope="col">
            <span className="ui-visually-hidden">{text.what}</span>
          </th>
          <th scope="col">{text.today}</th>
          <th scope="col">{text.weekCol}</th>
          <th scope="col">{text.all}</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row) => (
          <tr key={row.key}>
            <th scope="row">{row.label}</th>
            <td>{num.format(today[row.key])}</td>
            <td>{num.format(week[row.key])}</td>
            <td>{num.format(all[row.key])}</td>
          </tr>
        ))}
        <tr>
          <th scope="row">{text.rows.streak}</th>
          <td colSpan={3}>{text.streakCell(activity.streak.current, activity.streak.longest)}</td>
        </tr>
      </tbody>
    </table>
  )
}
