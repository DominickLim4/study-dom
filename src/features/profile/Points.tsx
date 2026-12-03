import type { PointsByRule, PointsRule } from '@/vault'
import { RULE_NAMES, profileStrings as text } from './strings'

const ORDER: readonly PointsRule[] = [
  'focus',
  'review',
  'attempt',
  'solved',
  'activity',
  'lesson',
  'course',
  'studied',
  'post',
]

/**
 * Where the points came from, rule by rule: bars at the true share of the largest, a zero without
 * a stub, the number in text beside each. How they are earned is its own panel (PointsGuide).
 */
export function Points({ byRule }: { byRule: PointsByRule }) {
  const rows = ORDER.map((rule) => ({ rule, points: byRule[rule] })).sort(
    (a, b) => b.points - a.points || ORDER.indexOf(a.rule) - ORDER.indexOf(b.rule),
  )
  const max = Math.max(0, ...rows.map((row) => row.points))
  return (
    <div className="pf-points">
      {max === 0 ? <p className="pf-quiet">{text.points.none}</p> : null}
      <table className="pf-points-table">
        <caption className="ui-visually-hidden">{text.points.byRule}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rule} data-zero={row.points === 0 || undefined}>
              <th scope="row">{RULE_NAMES[row.rule]}</th>
              <td className="pf-points-bar-cell" aria-hidden="true">
                <span className="pf-points-bar">
                  <span
                    className="pf-points-bar-fill"
                    style={{
                      transform: `scaleX(${String(max === 0 ? 0 : row.points / max)})`,
                    }}
                  />
                </span>
              </td>
              <td className="pf-points-value">{row.points.toLocaleString('pt-BR')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pf-quiet">
        {text.points.future} {text.points.packs}
      </p>
    </div>
  )
}
