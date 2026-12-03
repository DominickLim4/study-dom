import {
  BookOpen,
  Braces,
  CheckCheck,
  GraduationCap,
  Newspaper,
  NotebookPen,
  Play,
  Repeat,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import type { PointsRule } from '@/vault'
import { POINTS_RULES_V1 } from '@/session/profile'
import { pointsGuide } from './model'
import { profileStrings as text } from './strings'

const ICONS: Readonly<Record<PointsRule, LucideIcon>> = {
  focus: Timer,
  review: Repeat,
  attempt: Play,
  activity: CheckCheck,
  studied: NotebookPen,
  solved: Braces,
  lesson: BookOpen,
  post: Newspaper,
  course: GraduationCap,
}

/** "Como ganhar pontos": every way of earning, with the real values of the points table. */
export function PointsGuide() {
  return (
    <div className="pf-guide">
      <p className="pf-quiet">{text.guide.intro}</p>
      <ul className="pf-guide-list">
        {pointsGuide(POINTS_RULES_V1).map((line) => {
          const Icon = ICONS[line.rule]
          return (
            <li key={line.rule} className="pf-guide-row">
              <Icon aria-hidden="true" className="pf-guide-icon" />
              <span className="pf-guide-label">{line.label}</span>
              <span className="pf-guide-points">{line.points}</span>
            </li>
          )
        })}
      </ul>
      <p className="pf-quiet">{text.guide.once}</p>
    </div>
  )
}
