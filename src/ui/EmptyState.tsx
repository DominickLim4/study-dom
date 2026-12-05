import type { ReactNode } from 'react'
import './empty-state.css'

export interface EmptyStateProps {
  /** One sentence that states the fact: what is not there yet. */
  children: ReactNode
  /** The one next step, if there is one. */
  action?: ReactNode
  /** Marks the part for the app's guided tours. */
  'data-tour'?: string
}

/** An empty block keeps its frame: one sentence across the block, and the next step. */
export function EmptyState({ children, action, 'data-tour': tour }: EmptyStateProps) {
  return (
    <div className="ui-empty-state" data-tour={tour}>
      <p>{children}</p>
      {action}
    </div>
  )
}
