import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import './notice.css'

export type NoticeTone = 'neutral' | 'positive' | 'warning' | 'negative'

export interface NoticeProps {
  tone?: NoticeTone
  title?: ReactNode
  children?: ReactNode
  /** 'alert' interrupts a screen reader; use it only for a failure the person just caused. */
  role?: 'status' | 'alert' | 'none'
  action?: ReactNode
}

const icons = {
  neutral: Info,
  positive: CircleCheck,
  warning: TriangleAlert,
  negative: CircleAlert,
} as const

/** A quiet inline message: what happened, in words; the colour stays on the small icon. */
export function Notice({
  tone = 'neutral',
  title,
  children,
  role = 'status',
  action,
}: NoticeProps) {
  const Icon = icons[tone]
  return (
    <div className="ui-notice" data-tone={tone} role={role === 'none' ? undefined : role}>
      <Icon className="ui-notice-icon" aria-hidden="true" />
      <div className="ui-notice-body">
        {title === undefined ? null : <p className="ui-notice-title">{title}</p>}
        {children === undefined ? null : <div className="ui-notice-text">{children}</div>}
      </div>
      {action === undefined ? null : <div className="ui-notice-action">{action}</div>}
    </div>
  )
}
