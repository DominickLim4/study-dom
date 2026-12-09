import { X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { Button, IconButton, SegmentedControl } from '@/ui'
import { Switch } from '@/ui/Switch'
import type { IndexedQuestionTopic } from '@/vault'
import {
  PRACTICE_AMOUNTS,
  availableCount,
  type PracticeAmount,
  type PracticeCheck,
  type PracticeWhich,
} from './plan'
import { questionsStrings } from './strings'

const p = questionsStrings.panel

export interface PanelSettings {
  mix: boolean
  amount: PracticeAmount
  which: PracticeWhich
  check: PracticeCheck
}

export interface PracticePanelProps {
  topics: readonly IndexedQuestionTopic[]
  chosen: ReadonlySet<string>
  settings: PanelSettings
  onSettings: (settings: PanelSettings) => void
  onClear: () => void
  onStart: () => void
  onClose: () => void
  /** Moves the keyboard to the panel when it opens. */
  focusOnOpen: boolean
  /**
   * Opened by choosing a topic: on a phone only the count and "Começar" show, so the sheet does
   * not cover the list; "Ajustar" shows the rest. Beside the list it changes nothing.
   */
  peek: boolean
  onExpand: () => void
}

const amountValue = (amount: PracticeAmount): string => String(amount)
const amountOf = (value: string): PracticeAmount =>
  value === 'all' ? 'all' : (Number(value) as PracticeAmount)

/** "Montar a prática": the chosen topics and how to practise them. A side panel; a sheet on a phone. */
export function PracticePanel({
  topics,
  chosen,
  settings,
  onSettings,
  onClear,
  onStart,
  onClose,
  focusOnOpen,
  peek,
  onExpand,
}: PracticePanelProps) {
  const id = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const picked = topics.filter((topic) => chosen.has(topic.path))
  const available = availableCount(topics, [...chosen], settings.which)
  const count = settings.amount === 'all' ? available : Math.min(available, settings.amount)
  const set = (patch: Partial<PanelSettings>) => {
    onSettings({ ...settings, ...patch })
  }

  useEffect(() => {
    if (focusOnOpen) headingRef.current?.focus()
  }, [focusOnOpen])

  return (
    <aside
      className="qz-panel"
      aria-labelledby={`${id}-title`}
      data-panel-in="side"
      data-tour="questions-panel"
      data-peek={peek ? '' : undefined}
    >
      <header className="qz-panel-head">
        <h2 ref={headingRef} tabIndex={-1} id={`${id}-title`} className="qz-panel-title">
          {p.title}
        </h2>
        {peek ? (
          <Button size="sm" variant="ghost" className="qz-panel-expand" onClick={onExpand}>
            {p.adjust}
          </Button>
        ) : null}
        <IconButton label={p.close} icon={<X />} onClick={onClose} />
      </header>

      <div className="qz-panel-body">
        <section className="qz-panel-chosen" aria-label={p.chosen(picked.length)}>
          {picked.length === 0 ? (
            <p className="qz-quiet">{p.none}</p>
          ) : (
            <>
              <div className="qz-panel-count-row">
                <p className="qz-panel-count">{p.chosen(picked.length)}</p>
                <Button size="sm" variant="ghost" onClick={onClear}>
                  {p.clear}
                </Button>
              </div>
              <ul className="qz-chips">
                {picked.slice(0, 8).map((topic) => (
                  <li key={topic.path} className="qz-chip">
                    {topic.title}
                  </li>
                ))}
                {picked.length > 8 ? (
                  <li className="qz-chip qz-chip-more">+{String(picked.length - 8)}</li>
                ) : null}
              </ul>
            </>
          )}
        </section>

        <div className="qz-panel-field">
          <Switch
            checked={settings.mix}
            onCheckedChange={(mix) => {
              set({ mix })
            }}
            label={p.mix}
            description={settings.mix ? p.mixOn : p.mixOff}
          />
        </div>

        <div className="qz-panel-field">
          <span className="qz-panel-label">{p.amount}</span>
          <SegmentedControl
            label={p.amount}
            value={amountValue(settings.amount)}
            options={PRACTICE_AMOUNTS.map((amount) => ({
              value: amountValue(amount),
              label: amount === 'all' ? p.all : String(amount),
            }))}
            onValueChange={(value) => {
              set({ amount: amountOf(value) })
            }}
          />
        </div>

        <div className="qz-panel-field">
          <span className="qz-panel-label">{p.which}</span>
          <SegmentedControl<PracticeWhich>
            label={p.which}
            value={settings.which}
            options={[
              { value: 'all', label: p.whichAll },
              { value: 'new', label: p.whichNew },
              { value: 'wrong', label: p.whichWrong },
            ]}
            onValueChange={(which) => {
              set({ which })
            }}
          />
        </div>

        <div className="qz-panel-field">
          <span className="qz-panel-label">{p.check}</span>
          <SegmentedControl<PracticeCheck>
            label={p.check}
            value={settings.check}
            options={[
              { value: 'now', label: p.checkNow },
              { value: 'end', label: p.checkEnd },
            ]}
            onValueChange={(check) => {
              set({ check })
            }}
          />
        </div>
      </div>

      <footer className="qz-panel-foot">
        {picked.length > 0 && count === 0 ? (
          <p className="qz-quiet" role="status">
            {p.nothing}
          </p>
        ) : null}
        <Button variant="primary" disabled={count === 0} onClick={onStart} className="qz-start">
          {p.start(count)}
        </Button>
      </footer>
    </aside>
  )
}
