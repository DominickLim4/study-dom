import type { ReactNode } from 'react'
import './empty-state.css'

export interface EmptyStateProps {
  /** One sentence that states the fact: what is not there yet. */
  children: ReactNode
  /** The one next step, if there is one. */
  action?: ReactNode
}

/** An empty block keeps its frame: one sentence across the block, and the next step. */
export function EmptyState({ children, action }: EmptyStateProps) {
  return (
    <div className="ui-empty-state">
      <p>{children}</p>
      {action}
    </div>
  )
}
