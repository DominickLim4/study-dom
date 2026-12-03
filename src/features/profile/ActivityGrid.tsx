import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import type { ActivityGrid as Grid, GridCell } from '@/vault'
import {
  cellDescription,
  dayBreakdown,
  dayTitle,
  gridColumns,
  gridSummary,
  monthLabels,
} from './model'
import { profileStrings as text } from './strings'

const PHONE = '(max-width: 640px)'
const PHONE_WEEKS = 26

function usePhone(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = matchMedia(PHONE)
      query.addEventListener('change', listener)
      return () => {
        query.removeEventListener('change', listener)
      }
    },
    () => matchMedia(PHONE).matches,
    () => false,
  )
}

/** Rows with a visible label, as calendars of this kind usually mark them. */
const LABELLED_ROWS = new Set([1, 3, 5])

interface Tip {
  date: string
  left: number
  top: number
}

/**
 * The year of study, GitHub style: a column per week (Sunday on top), a square per day in five
 * steps of the accent, month names above and Seg/Qua/Sex at the side. A grid for the keyboard:
 * one square takes Tab, the arrows move by day (up, down) and by week (left, right), Home and End
 * go to the first day and to today; each square is named by its day in words. The pointer or the
 * keyboard shows the day's breakdown in a tooltip. The whole year is also one sentence.
 */
export function ActivityGrid({ grid }: { grid: Grid }) {
  const id = useId()
  const phone = usePhone()
  const columns = useMemo(() => gridColumns(grid, phone ? PHONE_WEEKS : grid.weeks), [grid, phone])
  const months = useMemo(() => monthLabels(columns), [columns])
  const cells = useMemo(
    () =>
      columns
        .flatMap((column) => column.days)
        .filter((cell): cell is GridCell => cell !== null)
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
    [columns],
  )
  const byDate = useMemo(() => new Map(cells.map((cell) => [cell.date, cell])), [cells])
  const [focused, setFocused] = useState<string | null>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const tabbable = focused !== null && byDate.has(focused) ? focused : grid.end

  // The latest week first: a narrow card opens scrolled to today.
  useLayoutEffect(() => {
    const element = scroller.current
    if (element !== null) element.scrollLeft = element.scrollWidth
  }, [columns.length])

  const show = (target: HTMLElement, date: string) => {
    const box = frame.current?.getBoundingClientRect()
    const cell = target.getBoundingClientRect()
    if (box === undefined) return
    // Centred on the square, kept inside the card.
    const half = Math.min(110, box.width / 2)
    setTip({
      date,
      left: Math.min(Math.max(cell.left - box.left + cell.width / 2, half), box.width - half),
      top: cell.top - box.top,
    })
  }

  const cellOf = (date: string) =>
    frame.current?.querySelector<HTMLElement>(`[data-date="${date}"]`) ?? null

  const move = (date: string) => {
    setFocused(date)
    const element = cellOf(date)
    if (element !== null) {
      element.focus()
      show(element, date)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const from = cells.findIndex((cell) => cell.date === (focused ?? grid.end))
    if (from === -1) return
    let to: number | null = null
    if (event.key === 'ArrowUp') to = from - 1
    else if (event.key === 'ArrowDown') to = from + 1
    else if (event.key === 'ArrowLeft') to = from - 7
    else if (event.key === 'ArrowRight') to = from + 7
    else if (event.key === 'Home') to = 0
    else if (event.key === 'End') to = cells.length - 1
    else if (event.key === 'Escape' && tip !== null) {
      event.preventDefault()
      setTip(null)
      return
    }
    if (to === null) return
    event.preventDefault()
    const target = cells[Math.min(cells.length - 1, Math.max(0, to))]
    if (target !== undefined) move(target.date)
  }

  const tipCell = tip === null ? null : (byDate.get(tip.date) ?? null)
  const tipLines = tipCell === null ? [] : dayBreakdown(tipCell.stats)

  // Month labels as header cells spanning the columns until the next label.
  const headers: { index: number; span: number; label: string }[] = []
  if (months.length === 0 || (months[0]?.index ?? 0) > 0) {
    headers.push({ index: 0, span: months[0]?.index ?? columns.length, label: '' })
  }
  months.forEach((month, position) => {
    const end = months[position + 1]?.index ?? columns.length
    headers.push({ index: month.index, span: end - month.index, label: month.label })
  })

  return (
    <div className="pf-grid">
      <div
        ref={frame}
        className="pf-grid-frame"
        onMouseLeave={() => {
          if (!frame.current?.contains(document.activeElement)) setTip(null)
        }}
      >
        <div
          ref={scroller}
          className="pf-grid-scroll"
          onScroll={() => {
            // The tooltip follows its square when the row scrolls under it.
            if (tip === null) return
            const element = cellOf(tip.date)
            if (element === null) setTip(null)
            else show(element, tip.date)
          }}
        >
          <table
            className="pf-grid-table"
            role="grid"
            aria-label={text.grid.label}
            aria-describedby={`${id}-summary`}
            aria-readonly="true"
            onKeyDown={onKeyDown}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setTip(null)
            }}
          >
            <thead aria-hidden="true">
              <tr>
                <th className="pf-grid-corner" />
                {headers.map((header) => (
                  <th key={header.index} colSpan={header.span} className="pf-grid-month">
                    <span>{header.label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {text.grid.weekdays.map((weekday, row) => (
                <tr key={weekday}>
                  <th scope="row" className="pf-grid-weekday">
                    <span aria-hidden="true">{LABELLED_ROWS.has(row) ? weekday : ''}</span>
                    <span className="ui-visually-hidden">{weekday}</span>
                  </th>
                  {columns.map((column) => {
                    const cell = column.days[row] ?? null
                    if (cell === null) return <td key={column.week} className="pf-cell-none" />
                    const description = cellDescription(cell, grid.end)
                    return (
                      <td
                        key={column.week}
                        role="gridcell"
                        className="pf-cell"
                        data-date={cell.date}
                        data-level={cell.level}
                        data-today={cell.date === grid.end || undefined}
                        tabIndex={cell.date === tabbable ? 0 : -1}
                        aria-label={description}
                        aria-selected={cell.date === focused}
                        onMouseEnter={(event) => {
                          show(event.currentTarget, cell.date)
                        }}
                        onFocus={(event) => {
                          setFocused(cell.date)
                          show(event.currentTarget, cell.date)
                        }}
                        onClick={(event) => {
                          event.currentTarget.focus()
                        }}
                      />
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {tip === null || tipCell === null ? null : (
          <div
            className="pf-grid-tip"
            aria-hidden="true"
            style={{ transform: `translate(${String(tip.left)}px, ${String(tip.top)}px)` }}
          >
            <div className="pf-grid-tip-box">
              <p className="pf-grid-tip-day">{dayTitle(tipCell.date, grid.end)}</p>
              {tipLines.length === 0 ? (
                <p className="pf-grid-tip-quiet">{text.grid.nothing}</p>
              ) : (
                <>
                  <p className="pf-grid-tip-points">
                    {text.grid.points(tipCell.stats?.points ?? 0)}
                  </p>
                  <ul>
                    {tipLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="pf-grid-foot">
        <p id={`${id}-summary`} className="pf-grid-summary">
          {gridSummary(grid)}
        </p>
        <div className="pf-grid-legend" aria-hidden="true">
          <span>{text.grid.less}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span key={level} className="pf-cell-swatch" data-level={level} />
          ))}
          <span>{text.grid.more}</span>
        </div>
      </div>
    </div>
  )
}
