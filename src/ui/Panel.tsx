import { useId, type ReactNode } from 'react'
import './panel.css'

export interface PanelProps {
  title?: ReactNode
  /** Heading level of the title inside the screen's outline. */
  level?: 2 | 3
  /** Real actions only, at the right of the title. */
  actions?: ReactNode
  children: ReactNode
  className?: string
  /** Marks the part for the app's guided tours. */
  'data-tour'?: string
}

/** A tonal panel one step off the sheet, holding its title and its content directly. */
export function Panel({
  title,
  level = 2,
  actions,
  children,
  className,
  'data-tour': tour,
}: PanelProps) {
  const titleId = useId()
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <section
      className={['ui-panel', className].filter(Boolean).join(' ')}
      aria-labelledby={title === undefined ? undefined : titleId}
      data-tour={tour}
    >
      {title === undefined && actions === undefined ? null : (
        <header className="ui-panel-header">
          {title === undefined ? null : (
            <Heading id={titleId} className="ui-panel-title">
              {title}
            </Heading>
          )}
          {actions === undefined ? null : <div className="ui-panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}
