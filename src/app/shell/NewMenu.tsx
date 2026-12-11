import {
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
import { useMemo, useRef } from 'react'
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui'
import {
  getModules,
  isAvailable,
  runCommand,
  useCommands,
  useModules,
  type CreateEntry,
  type ModuleIcon,
} from '@/kernel'
import { formatShortcut } from '@/app/commands/shortcuts'
import { useFilesHost } from '@/app/files-host'
import { strings } from '@/app/strings'
import { areaIcon } from './nav-model'

const text = strings.newMenu

export interface NewMenuItem {
  /** The palette command it runs, so the menu and the palette do the same thing. */
  command: string
  label: string
  icon: ModuleIcon
}

interface Placed extends NewMenuItem {
  section: CreateEntry['section']
  order: number
  app: boolean
}

/**
 * The app's own items, in the order a study day needs them, separated by kind into three sections;
 * each at 10, 20, … in its section, so a module's item can go between them.
 */
const APP_ITEMS: readonly Omit<Placed, 'app'>[] = [
  { section: 0, order: 10, command: 'notes.new', label: text.note, icon: FilePlus2 },
  { section: 0, order: 20, command: 'notes.daily', label: text.daily, icon: CalendarDays },
  { section: 0, order: 30, command: 'tasks.capture', label: text.task, icon: ListPlus },
  { section: 0, order: 50, command: 'drawings.new', label: text.drawing, icon: PenTool },
  { section: 1, order: 10, command: 'problems.new', label: text.problem, icon: Braces },
  { section: 1, order: 20, command: 'questions.new', label: text.question, icon: ClipboardCheck },
  {
    section: 1,
    order: 30,
    command: 'questions.newTopic',
    label: text.questionTopic,
    icon: ClipboardList,
  },
  { section: 1, order: 40, command: 'courses.new', label: text.course, icon: GraduationCap },
  { section: 1, order: 50, command: 'tracks.new', label: text.track, icon: RouteIcon },
  { section: 1, order: 60, command: 'decks.new', label: text.deck, icon: GalleryVerticalEnd },
  { section: 1, order: 70, command: 'courses.import', label: text.importPackage, icon: FileUp },
  { section: 2, order: 10, command: 'blog.newPost', label: text.post, icon: Newspaper },
]

const SECTIONS = [0, 1, 2] as const

function byOrder(a: Placed, b: Placed): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.app !== b.app) return a.app ? -1 : 1
  return a.command < b.command ? -1 : a.command > b.command ? 1 : 0
}

/**
 * Everything that can be made, section by section: the app's items and those the modules in use
 * declare (`create`), each at its order (a tie: the app's first). Read when called, never at import.
 */
export function newMenuGroups(): readonly (readonly NewMenuItem[])[] {
  const placed: Placed[] = APP_ITEMS.map((item) => ({ ...item, app: true }))
  for (const definition of getModules().modules) {
    for (const entry of definition.create ?? []) {
      placed.push({
        command: entry.command,
        label: entry.label,
        icon: entry.icon ?? areaIcon(definition.id),
        section: entry.section,
        order: entry.order,
        app: false,
      })
    }
  }
  return SECTIONS.map((section) =>
    placed
      .filter((item) => item.section === section)
      .sort(byOrder)
      .map(({ command, label, icon }) => ({ command, label, icon })),
  )
}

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
