import type { StudyActivity, StudyTotals } from '@/vault'
import { homeStrings as text } from './strings'

const num = new Intl.NumberFormat('pt-BR')

const ROWS: readonly { key: keyof StudyTotals; label: string }[] = [
  { key: 'focusMinutes', label: text.progress.rows.focusMinutes },
  { key: 'attempts', label: text.progress.rows.attempts },
  { key: 'problemsSolved', label: text.progress.rows.problemsSolved },
  { key: 'reviews', label: text.progress.rows.reviews },
  { key: 'lessonsDone', label: text.progress.rows.lessonsDone },
  { key: 'notesStudied', label: text.progress.rows.notesStudied },
]

/** The streak and the week's totals, in a line under the retention line. */
export function WeekLine({ activity }: { activity: StudyActivity }) {
  const week = activity.totals.week
  return (
    <p className="home-week">
      <span>{text.progress.streak(activity.streak.current, activity.streak.longest)}</span>
      <span>{text.progress.weekLine(week.focusMinutes, week.reviews, week.attempts)}</span>
    </p>
  )
}

/** Progresso: today, this week and all time, in plain numbers. */
export function ProgressTable({ activity }: { activity: StudyActivity }) {
  const { today, week, all } = activity.totals
  return (
    <table className="home-progress">
      <thead>
        <tr>
          <th scope="col">
            <span className="ui-visually-hidden">{text.progress.what}</span>
          </th>
          <th scope="col">{text.progress.today}</th>
          <th scope="col">{text.progress.weekCol}</th>
          <th scope="col">{text.progress.all}</th>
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
          <th scope="row">{text.progress.rows.streak}</th>
          <td colSpan={3}>
            {text.progress.streakCell(activity.streak.current, activity.streak.longest)}
          </td>
        </tr>
      </tbody>
    </table>
  )
}
