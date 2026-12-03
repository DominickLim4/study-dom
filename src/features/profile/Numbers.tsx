import {
  BookOpen,
  Braces,
  CalendarCheck,
  NotebookPen,
  Repeat,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import type { ProfileTotals } from '@/vault'
import { CountUp } from './CountUp'
import { profileStrings as text } from './strings'

function Tile({
  icon: Icon,
  label,
  value,
  format,
  detail,
}: {
  icon: LucideIcon
  label: string
  value: number
  format?: (value: number) => string
  detail: string
}) {
  return (
    <div className="pf-tile">
      <dt className="pf-tile-label">
        <Icon aria-hidden="true" />
        {label}
      </dt>
      <dd className="pf-tile-value">
        <CountUp value={value} {...(format === undefined ? {} : { format })} />
      </dd>
      <dd className="pf-tile-detail">{detail}</dd>
    </div>
  )
}

/** The totals in six plain tiles, each a big number and one line of detail. Zero is zero. */
export function Numbers({ totals, longest }: { totals: ProfileTotals; longest: number }) {
  const solved = totals.solvedByDifficulty
  const t = text.numbers
  return (
    <dl className="pf-tiles">
      <Tile
        icon={Timer}
        label={t.focusTime}
        value={totals.focusMinutes}
        format={t.focusHours}
        detail={t.focusSessions(totals.focusSessions)}
      />
      <Tile
        icon={CalendarCheck}
        label={t.days}
        value={totals.studyDays}
        detail={t.record(longest)}
      />
      <Tile
        icon={Repeat}
        label={t.reviewed}
        value={totals.reviews}
        detail={t.reviewedSplit(totals.cardReviews, totals.problemReviews)}
      />
      <Tile
        icon={Braces}
        label={t.solved}
        value={totals.problemsSolved}
        detail={t.solvedSplit(solved.easy, solved.medium, solved.hard, solved.unknown)}
      />
      <Tile
        icon={BookOpen}
        label={t.lessons}
        value={totals.lessonsDone}
        detail={t.lessonsCourses(totals.coursesDone)}
      />
      <Tile
        icon={NotebookPen}
        label={t.reading}
        value={totals.notesStudied}
        detail={t.writing(totals.postsPublished, totals.packs)}
      />
    </dl>
  )
}
