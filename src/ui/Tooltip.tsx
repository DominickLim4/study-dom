import { Tooltip as RadixTooltip } from 'radix-ui'
import type { ReactElement, ReactNode } from 'react'
import './tooltip.css'

/** Wrap the app once; tooltips share one open delay. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={500} skipDelayDuration={300}>
      {children}
    </RadixTooltip.Provider>
  )
}

export interface TooltipProps {
  content: ReactNode
  /** One focusable element; it keeps its own accessible name. */
  children: ReactElement
  side?: 'top' | 'right' | 'bottom' | 'left'
  /** Controlled, for a tooltip that shows only in some states. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function Tooltip({ content, children, side = 'bottom', open, onOpenChange }: TooltipProps) {
  return (
    <RadixTooltip.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
    >
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content className="ui-tooltip" side={side} sideOffset={6}>
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  )
}
