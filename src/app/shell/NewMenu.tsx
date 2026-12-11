import { ChevronDown, FolderPlus, Plus } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui'
import { isAvailable, runCommand, useCommands, useModules } from '@/kernel'
import { formatShortcut } from '@/app/commands/shortcuts'
import { useFilesHost } from '@/app/files-host'
import { strings } from '@/app/strings'
import { newMenuGroups } from './new-items'

export { newMenuGroups, type NewMenuItem } from './new-items'

const text = strings.newMenu

export interface NewMenuProps {
  apple: boolean
  /** Commands of the areas hidden from the navigation: left out of the menu. */
  hiddenCommands?: ReadonlySet<string>
  /** On a phone's top bar: the icon alone, with "Novo" as its name and tooltip. */
  compact?: boolean
}

const PHONE_QUERY = '(max-width: 640px)'

/**
 * "Novo", in the top bar: one labelled place to make anything (a note, a task, a reading, a
 * drawing, a problem, a course, a track, a folder). Each item runs the palette's own command,
 * after the menu has let go of the focus, so a dialog it opens takes the keyboard.
 */
const NONE: ReadonlySet<string> = new Set()

export function NewMenu({ apple, compact = false, hiddenCommands = NONE }: NewMenuProps) {
  const commands = useCommands()
  const modules = useModules()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the items follow the modules in use
  const groups = useMemo(() => newMenuGroups(), [modules])
  const { actions } = useFilesHost()
  const after = useRef<(() => void) | null>(null)

  const run = (id: string) => {
    after.current = () => {
      runCommand(id)
    }
  }

  return (
    <Menu>
      <MenuTrigger asChild>
        {compact ? (
          <IconButton label={text.label} icon={<Plus />} ground="frame" data-tour="new" />
        ) : (
          <button type="button" className="app-module app-new" data-tour="new">
            <Plus className="app-new-icon" aria-hidden="true" />
            <span>{text.label}</span>
            <ChevronDown className="app-new-chevron" aria-hidden="true" />
          </button>
        )}
      </MenuTrigger>
      <MenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          const next = after.current
          after.current = null
          if (next === null) return
          event.preventDefault()
          next()
        }}
      >
        {groups
          .map((all) => all.filter((item) => !hiddenCommands.has(item.command)))
          .filter((group) => group.length > 0)
          .map((group, at) => (
            <div key={group[0]?.command ?? at} role="none">
              {at === 0 ? null : <MenuSeparator />}
              {group.map((item) => {
                const command = commands.find((candidate) => candidate.id === item.command)
                if (command === undefined) return null
                const Icon = item.icon
                return (
                  <MenuItem
                    key={item.command}
                    icon={<Icon aria-hidden="true" />}
                    disabled={!isAvailable(command)}
                    {...(command.shortcut === undefined
                      ? {}
                      : { shortcut: formatShortcut(command.shortcut, apple) })}
                    onSelect={() => {
                      run(item.command)
                    }}
                  >
                    {item.label}
                  </MenuItem>
                )
              })}
            </div>
          ))}
        {/* A folder is named in the sidebar's tree; on a phone, from the tree's own options. */}
        {matchMedia(PHONE_QUERY).matches || hiddenCommands.has('notes.new') ? null : (
          <>
            <MenuSeparator />
            <MenuItem
              icon={<FolderPlus aria-hidden="true" />}
              onSelect={() => {
                after.current = () => {
                  actions.request({ type: 'create', kind: 'dir' })
                }
              }}
            >
              {text.folder}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
