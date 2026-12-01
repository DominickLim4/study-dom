import { Dialog as RadixDialog, VisuallyHidden } from 'radix-ui'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from './IconButton'
import { uiStrings } from './strings'
import './dialog.css'

export const Dialog = RadixDialog.Root
export const DialogTrigger = RadixDialog.Trigger
export const DialogClose = RadixDialog.Close

export interface DialogContentProps {
  title: string
  /** Hide the title visually; it still names the dialog. */
  hideTitle?: boolean
  description?: ReactNode
  /** 'center': a modal card. 'palette': a top-anchored command surface. 'sheet': the whole screen. */
  variant?: 'center' | 'palette' | 'sheet'
  /** Show the close button in the corner. */
  closeButton?: boolean
  footer?: ReactNode
  children?: ReactNode
  className?: string
  /** Prevent the default to keep focus where an action moved it. */
  onCloseAutoFocus?: (event: Event) => void
  onOpenAutoFocus?: (event: Event) => void
}

/** Modal content: traps focus while open and returns it to the trigger when it closes. */
export function DialogContent({
  title,
  hideTitle = false,
  description,
  variant = 'center',
  closeButton = variant !== 'palette',
  footer,
  children,
  className,
  onCloseAutoFocus,
  onOpenAutoFocus,
}: DialogContentProps) {
  const titleNode = <RadixDialog.Title className="ui-dialog-title">{title}</RadixDialog.Title>
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="ui-dialog-overlay" data-variant={variant} />
      <RadixDialog.Content
        className={['ui-dialog', className].filter(Boolean).join(' ')}
        data-variant={variant}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
        {...(onOpenAutoFocus === undefined ? {} : { onOpenAutoFocus })}
      >
        {hideTitle && !closeButton ? (
          <VisuallyHidden.Root>{titleNode}</VisuallyHidden.Root>
        ) : (
          <header className="ui-dialog-header">
            {hideTitle ? <VisuallyHidden.Root>{titleNode}</VisuallyHidden.Root> : titleNode}
            {closeButton ? (
              <RadixDialog.Close asChild>
                <IconButton
                  label={uiStrings.close}
                  icon={<X />}
                  tooltip={false}
                  className="ui-dialog-close"
                />
              </RadixDialog.Close>
            ) : null}
          </header>
        )}
        {description === undefined ? null : (
          <RadixDialog.Description className="ui-dialog-description">
            {description}
          </RadixDialog.Description>
        )}
        {children}
        {footer === undefined ? null : <footer className="ui-dialog-footer">{footer}</footer>}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  )
}
