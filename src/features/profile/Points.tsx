import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import type { PointsByRule, PointsRule } from '@/vault'
import { POINTS_RULES_V1 } from '@/session/profile'
import { RULE_NAMES, profileStrings as text, rulesInWords } from './strings'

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
 * Where the points came from, rule by rule (bars at the true share of the largest, a zero without
 * a stub, the number in text beside each), and how they are earned, behind a disclosure.
 */
export function Points({ byRule, version }: { byRule: PointsByRule; version: number }) {
  const id = useId()
  const [open, setOpen] = useState(false)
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
      <p className="pf-quiet">{text.points.future}</p>
      <div className="pf-disclosure">
        <button
          type="button"
          className="pf-disclosure-button"
          aria-expanded={open}
          aria-controls={`${id}-rules`}
          onClick={() => {
            setOpen((value) => !value)
          }}
        >
          <ChevronDown aria-hidden="true" />
          {text.points.rulesToggle}
        </button>
        <div id={`${id}-rules`} className="pf-disclosure-body" hidden={!open}>
          <ul className="pf-rules">
            {rulesInWords(POINTS_RULES_V1).map((rule) => (
              <li key={rule.rule}>{rule.text}</li>
            ))}
          </ul>
          <p className="pf-quiet">
            {text.points.packs} {text.points.version(version)}
          </p>
        </div>
      </div>
    </div>
  )
}
