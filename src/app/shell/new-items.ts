import {
  CalendarDays,
  FilePlus2,
  FileUp,
  GalleryVerticalEnd,
  GraduationCap,
  PenTool,
} from 'lucide-react'
import { getModules, type CreateEntry, type ModuleIcon } from '@/kernel'
import { strings } from '@/app/strings'
import { areaIcon } from './nav-model'

// What "Novo" offers to make: the app's own items and those the modules in use declare
// (`create`). Apart from the menu itself, so Início's guide can name them without the menu's code.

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
  /** How Início's guide names what it makes ("uma nota"); not named without it. */
  thing?: string
  app: boolean
}

/**
 * The app's own items, in the order a study day needs them, separated by kind into three sections;
 * each at 10, 20, … in its section, so a module's item can go between them.
 */
const APP_ITEMS: readonly Omit<Placed, 'app'>[] = [
  {
    section: 0,
    order: 10,
    command: 'notes.new',
    label: text.note,
    icon: FilePlus2,
    thing: text.things.note,
  },
  { section: 0, order: 20, command: 'notes.daily', label: text.daily, icon: CalendarDays },
  {
    section: 0,
    order: 50,
    command: 'drawings.new',
    label: text.drawing,
    icon: PenTool,
    thing: text.things.drawing,
  },
  {
    section: 1,
    order: 40,
    command: 'courses.new',
    label: text.course,
    icon: GraduationCap,
    thing: text.things.course,
  },
  {
    section: 1,
    order: 60,
    command: 'decks.new',
    label: text.deck,
    icon: GalleryVerticalEnd,
    thing: text.things.deck,
  },
  { section: 1, order: 70, command: 'courses.import', label: text.importPackage, icon: FileUp },
]

const SECTIONS = [0, 1, 2] as const

function byOrder(a: Placed, b: Placed): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.app !== b.app) return a.app ? -1 : 1
  return a.command < b.command ? -1 : a.command > b.command ? 1 : 0
}

/** Every item, section by section, each at its order (a tie: the app's first). */
function placedGroups(): Placed[][] {
  const placed: Placed[] = APP_ITEMS.map((item) => ({ ...item, app: true }))
  for (const definition of getModules().modules) {
    for (const entry of definition.create ?? []) {
      placed.push({
        command: entry.command,
        label: entry.label,
        icon: entry.icon ?? areaIcon(definition.id),
        section: entry.section,
        order: entry.order,
        ...(entry.thing === undefined ? {} : { thing: entry.thing }),
        app: false,
      })
    }
  }
  return SECTIONS.map((section) => placed.filter((item) => item.section === section).sort(byOrder))
}

/**
 * Everything that can be made, section by section: the app's items and those the modules in use
 * declare (`create`), each at its order (a tie: the app's first). Read when called, never at import.
 */
export function newMenuGroups(): readonly (readonly NewMenuItem[])[] {
  return placedGroups().map((group) =>
    group.map(({ command, label, icon }) => ({ command, label, icon })),
  )
}

/**
 * What "Novo" makes, as Início's guide names it ("uma nota", "uma tarefa"), in the order "Novo"
 * lists it; without the items whose command is hidden (its area is hidden from the navigation).
 */
export function newThings(hiddenCommands: ReadonlySet<string>): string[] {
  return placedGroups()
    .flat()
    .flatMap((item) =>
      item.thing === undefined || hiddenCommands.has(item.command) ? [] : [item.thing],
    )
}
