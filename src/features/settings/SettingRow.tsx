import { useId, type ReactNode } from 'react'

export interface SettingRowProps {
  title: string
  text: string
  children: ReactNode
}

/** A label column (title and one line about it) beside the panel that holds the setting. */
export function SettingRow({ title, text, children }: SettingRowProps) {
  const titleId = useId()
  return (
    <section className="settings-row" aria-labelledby={titleId}>
      <div className="settings-label">
        <h2 id={titleId}>{title}</h2>
        <p>{text}</p>
      </div>
      <div className="settings-panel">{children}</div>
    </section>
  )
}
