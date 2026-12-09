import {
  BookMarked,
  Braces,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  FileUp,
  FolderPlus,
  GalleryVerticalEnd,
  GraduationCap,
  ListPlus,
  Newspaper,
  PenTool,
  Plus,
  Route as RouteIcon,
} from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui'
import { isAvailable, runCommand, useCommands } from '@/app/commands/registry'
import { formatShortcut } from '@/app/commands/shortcuts'
import { useFilesHost } from '@/app/files-host'
import { strings } from '@/app/strings'

const text = strings.newMenu

interface Item {
  /** The palette command it runs, so the menu and the palette do the same thing. */
  command: string
  label: string
  icon: ReactNode
}

/** Everything that can be made, in the order a study day needs it; separated by kind. */
const GROUPS: readonly (readonly Item[])[] = [
  [
    { command: 'notes.new', label: text.note, icon: <FilePlus2 aria-hidden="true" /> },
    { command: 'notes.daily', label: text.daily, icon: <CalendarDays aria-hidden="true" /> },
    { command: 'tasks.capture', label: text.task, icon: <ListPlus aria-hidden="true" /> },
    { command: 'readings.new', label: text.reading, icon: <BookMarked aria-hidden="true" /> },
    { command: 'drawings.new', label: text.drawing, icon: <PenTool aria-hidden="true" /> },
  ],
  [
    { command: 'problems.new', label: text.problem, icon: <Braces aria-hidden="true" /> },
    {
      command: 'questions.new',
      label: text.question,
      icon: <ClipboardCheck aria-hidden="true" />,
    },
    {
      command: 'questions.newTopic',
      label: text.questionTopic,
      icon: <ClipboardList aria-hidden="true" />,
    },
    { command: 'courses.new', label: text.course, icon: <GraduationCap aria-hidden="true" /> },
    { command: 'tracks.new', label: text.track, icon: <RouteIcon aria-hidden="true" /> },
    {
      command: 'decks.new',
      label: text.deck,
      icon: <GalleryVerticalEnd aria-hidden="true" />,
    },
    { command: 'courses.import', label: text.importPackage, icon: <FileUp aria-hidden="true" /> },
  ],
  [{ command: 'blog.newPost', label: text.post, icon: <Newspaper aria-hidden="true" /> }],
]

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
        {GROUPS.map((all) => all.filter((item) => !hiddenCommands.has(item.command)))
          .filter((group) => group.length > 0)
          .map((group, at) => (
            <div key={group[0]?.command ?? at} role="none">
              {at === 0 ? null : <MenuSeparator />}
              {group.map((item) => {
                const command = commands.find((candidate) => candidate.id === item.command)
                if (command === undefined) return null
                return (
                  <MenuItem
                    key={item.command}
                    icon={item.icon}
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
