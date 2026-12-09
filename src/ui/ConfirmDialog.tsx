import { AlertDialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { Button } from './Button'
import { uiStrings } from './strings'
import './dialog.css'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** The consequence, in words. */
  description: ReactNode
  children?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  /** While the action runs, the dialog stays open and cannot be dismissed. */
  busy?: boolean
  onConfirm: () => void
  /** A third answer, between cancelling and confirming (as "Guardar e fechar"). */
  secondary?: { label: string; onSelect: () => void }
  /** Where the keyboard goes on close; by default, back to what had it before. */
  onCloseAutoFocus?: (event: Event) => void
}

/** A confirmation that must be answered: Escape or Cancel dismiss it, focus starts on Cancel. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = uiStrings.cancel,
  tone = 'danger',
  busy = false,
  onConfirm,
  secondary,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="ui-dialog-overlay" data-variant="center" />
        <AlertDialog.Content
          className="ui-dialog"
          data-variant="center"
          aria-busy={busy}
          {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
        >
          <AlertDialog.Title className="ui-dialog-title">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="ui-dialog-description">{description}</div>
          </AlertDialog.Description>
          {children}
          <footer className="ui-dialog-footer">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" disabled={busy}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            {secondary === undefined ? null : (
              <Button variant="secondary" disabled={busy} onClick={secondary.onSelect}>
                {secondary.label}
              </Button>
            )}
            <Button
              variant={tone === 'danger' ? 'danger' : 'primary'}
              busy={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </footer>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
