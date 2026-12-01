import './kbd.css'

export interface KbdProps {
  /** Already formatted for the platform, for example '⌘K' or 'Ctrl+K'. */
  children: string
}

export function Kbd({ children }: KbdProps) {
  return <kbd className="ui-kbd">{children}</kbd>
}
