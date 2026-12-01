import { Command as Cmdk } from 'cmdk'
import { useRef, type RefObject } from 'react'
import { Dialog, DialogContent, Kbd } from '@/ui'
import { strings } from '@/app/strings'
import { isAvailable, useCommands, type Command } from './registry'
import { formatShortcut } from './shortcuts'
import './palette.css'

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  apple: boolean
  /**
   * The control that opened the palette, if any. Safari does not focus a button on click, so the
   * element to return to cannot always be read from the focus.
   */
  openerRef?: RefObject<HTMLElement | null>
}

function groupCommands(commands: Command[]): [string, Command[]][] {
  const groups = new Map<string, Command[]>()
  for (const command of commands) {
    const group = command.group ?? ''
    groups.set(group, [...(groups.get(group) ?? []), command])
  }
  return [...groups]
}

/** Every available command, filtered as you type; arrows move, Enter runs, Escape closes. */
export function CommandPalette({ open, onOpenChange, apple, openerRef }: CommandPaletteProps) {
  const commands = useCommands().filter((command) => command.hidden !== true)
  const chosen = useRef<Command | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={strings.palette.title}
        hideTitle
        variant="palette"
        onOpenAutoFocus={() => {
          const focused = document.activeElement
          returnFocus.current =
            openerRef?.current ??
            (focused instanceof HTMLElement && focused !== document.body ? focused : null)
          if (openerRef !== undefined) openerRef.current = null
        }}
        onCloseAutoFocus={(event) => {
          const command = chosen.current
          const target = returnFocus.current
          chosen.current = null
          returnFocus.current = null
          // The palette opens from a shortcut as often as from its button, so it has no single
          // trigger to return to: focus goes back to wherever it was when the palette opened.
          event.preventDefault()
          if (target?.isConnected === true) target.focus({ preventScroll: true })
          // Run once the palette is gone, so the command acts on the screen, not on the dialog.
          if (command !== null) void command.run()
        }}
      >
        <Cmdk className="app-palette" label={strings.palette.title} loop>
          <Cmdk.Input className="app-palette-input" placeholder={strings.palette.placeholder} />
          <Cmdk.List className="app-palette-list">
            <Cmdk.Empty className="app-palette-empty">{strings.palette.empty}</Cmdk.Empty>
            {groupCommands(commands.filter(isAvailable)).map(([group, items]) => (
              <Cmdk.Group key={group} heading={group} className="app-palette-group">
                {items.map((command) => (
                  <Cmdk.Item
                    key={command.id}
                    value={command.title}
                    keywords={command.keywords ?? []}
                    className="app-palette-item"
                    onSelect={() => {
                      chosen.current = command
                      onOpenChange(false)
                    }}
                  >
                    <span className="app-palette-title">{command.title}</span>
                    {command.shortcut === undefined ? null : (
                      <Kbd>{formatShortcut(command.shortcut, apple)}</Kbd>
                    )}
                  </Cmdk.Item>
                ))}
              </Cmdk.Group>
            ))}
          </Cmdk.List>
        </Cmdk>
      </DialogContent>
    </Dialog>
  )
}
