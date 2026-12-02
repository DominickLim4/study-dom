import type { Editor } from '@tiptap/core'
import { forwardRef, type KeyboardEvent, type ReactNode } from 'react'

export interface ToolbarProps {
  editor: Editor
  label: string
  className?: string
  children: ReactNode
}

function buttonsOf(toolbar: HTMLElement): HTMLElement[] {
  return Array.from(
    toolbar.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'),
  )
}

/**
 * A floating toolbar: one tab stop, arrows move between its controls (ARIA toolbar pattern),
 * Escape returns to the text with its selection.
 */
export const Toolbar = forwardRef<HTMLDivElement, ToolbarProps>(function Toolbar(
  { editor, label, className, children },
  ref,
) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A menu opened from the bar handles its own keys (Escape closes it, back to its button).
    if (event.target instanceof Element && event.target.closest('[role="menu"]') !== null) return
    if (event.key === 'Escape') {
      event.preventDefault()
      editor.commands.focus()
      return
    }
    if (event.target instanceof HTMLInputElement) return
    const controls = buttonsOf(event.currentTarget)
    const at = controls.indexOf(event.target as HTMLElement)
    if (at === -1) return
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (at + 1) % controls.length
    else if (event.key === 'ArrowLeft') next = (at - 1 + controls.length) % controls.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = controls.length - 1
    if (next === null) return
    event.preventDefault()
    controls[next]?.focus()
  }

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      className={['note-toolbar', className].filter(Boolean).join(' ')}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        // Buttons act on the selection; keep it in the editor.
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}
    >
      {children}
    </div>
  )
})

export interface ToolButtonProps {
  label: string
  shortcut?: string
  icon: ReactNode
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

export function ToolButton({ label, shortcut, icon, active, disabled, onClick }: ToolButtonProps) {
  return (
    <button
      type="button"
      className="note-tool"
      aria-label={label}
      title={shortcut === undefined ? label : `${label} (${shortcut})`}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  )
}

/** Moves focus into the first visible toolbar inside `root` (Alt+F10). */
export function focusToolbar(root: HTMLElement | null): boolean {
  const toolbar = root?.querySelector<HTMLElement>('.note-toolbar')
  if (!toolbar) return false
  const first = buttonsOf(toolbar)[0]
  first?.focus()
  return first !== undefined
}
