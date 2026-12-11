import type { ComponentType, ReactNode, Ref } from 'react'
import type { VaultFS, VaultPath } from '@/platform/types'
import type { VaultIndex } from '@/vault'
import type { MenuBarEntry, MenuBarItem } from '@/ui/menu-bar-entries'
import type { Command } from './commands'
import type { SlotContribution } from './slots'

// The module contract: what a module declares, in a light `module.ts` of its own, so the shell can
// read the declarations instead of knowing each module. The declaration never imports the module's
// screen: `route.load` brings it on demand, from inside the module's folder.

/** The groups of the navigation, in the order the app shows them. */
export const NAV_GROUP_IDS = ['today', 'library', 'practice', 'writing'] as const
export type NavGroupId = (typeof NAV_GROUP_IDS)[number]

export type ModuleIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>

/** How a module reads and writes its own URLs, below its segment. `L` is its location. */
export interface ModuleLocation<L> {
  /** The first segment of the module's URLs ('leituras'); the id when absent. */
  slug?: string
  /** Never throws: anything invalid gives the module's default location. */
  parse(path: readonly string[], query: string): L
  /**
   * The address of a location: path segments (not encoded) and the part after '?' (as written).
   * Reading it back gives the same location, so the address the shell writes is stable.
   */
  format(location: L): { path: readonly string[]; query: string }
  /** The key of the palette's recent entry for this location; null keeps it out of the recents. */
  recentKey?(location: L): string | null
  /** Whether the module's guide may start by itself here; the default is the empty path. */
  startsTour?(location: L): boolean
  /**
   * The module's location that shows this file of one of its `folders`; null (or absent) when the
   * module does not show it, and the app shows the file as its kind (a note in the notes).
   */
  ofPath?(path: VaultPath): L | null
  /**
   * The note this location is about (a problem's statement), the inverse of `ofPath`; null (or
   * absent) when it is about none. The focus timer and the comparison of places read it.
   */
  pathOf?(location: L): VaultPath | null
  /**
   * The title of a pane at this location (its header, the label of its region, the pane
   * switcher); the module's label when absent or null.
   */
  title?(location: L): string | null
  /**
   * Whether only one pane may show this location (an editor): asking for it while another pane
   * shows it gives that pane the focus instead.
   */
  single?(location: L): boolean
  /**
   * The location whose screen this one shows: locations with the same screen are one screen, which
   * stays mounted (its scroll, its focus, no entrance) while a pane goes from one to another. Each
   * location is its own screen when absent.
   */
  screen?(location: L): L
}

export interface ScreenProps<L> {
  location: L
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  paneChrome?: ReactNode
}

export interface ModuleRoute<L> {
  location: ModuleLocation<L>
  load(): Promise<{ Screen: ComponentType<ScreenProps<L>> }>
  texts: { loading: string; loadFailed: string }
  /**
   * Whether the screen's top strip is the pane's header at this location: the pane's controls then
   * come to the screen in `paneChrome` (and to the pane's waiting screen) instead of a strip above.
   */
  ownsHeader?(location: L): boolean
}

export interface CommandContext<L> {
  /** This module's location in the focused pane, when the pane shows this module. */
  here(): L | null
}

export interface CommandSpec<L> extends Omit<Command, 'group' | 'run'> {
  /** 'navigation' puts it under "Navegação"; otherwise under the module's label. */
  group?: 'navigation'
  /** Hidden from the palette and from "Novo" while the module's area is hidden. */
  area?: boolean
  run(context: CommandContext<L>): void | Promise<void>
}

/** An item of "Novo": in one of its three sections, at its order there (the app's at 10, 20, …). */
export interface CreateEntry {
  /** One of the module's own commands. */
  command: string
  label: string
  section: 0 | 1 | 2
  order: number
  /** The module's icon in the navigation when absent. */
  icon?: ModuleIcon
  /**
   * What it makes, as Início's guide names it in its step on "Novo" ("uma tarefa"), in the order
   * "Novo" lists the items; without it, the guide does not name it.
   */
  thing?: string
}

/** What a module's menu in the menu bar is made with. */
export interface ModuleMenuContext<L> {
  /** The module's location on screen (the pane in focus); null when another area is. */
  here: L | null
  /** An item that goes to `location`, marked current when that is the place on screen. */
  item(id: string, label: string, location: L): MenuBarItem
  /**
   * `items` cut to what a menu shows of a long list, then a separator ('<id>-sep-all') and "Ver
   * todos (N)…" ('<id>-all'), which goes to `all`; `items` as they are when they fit.
   */
  capped(id: string, items: readonly MenuBarEntry[], all: L): readonly MenuBarEntry[]
}

/** Where a module's menu reads its facts from, in the background. */
export interface ModuleMenuSource {
  /** The open vault's files. */
  fs: VaultFS
  /** The open vault's index, the one the session gives the features. */
  index: VaultIndex
}

/**
 * A module's menu in the menu bar: its code comes when the bar is shown, never with the module.
 * `D` is what it reads in the background to list (labels, the latest items), if anything.
 */
export interface ModuleMenu<L, D = undefined> {
  /**
   * Read in the background once the menu's code arrives while the bar is shown, and again (a few
   * seconds later) when something changes in one of the module's `folders`; never when it opens.
   */
  read?(source: ModuleMenuSource): Promise<D>
  /** `read` also runs again when the event log changes (an attempt changes what is recent). */
  log?: true
  /**
   * `read` runs again (a few seconds later) after a change in any folder of the vault, not only in
   * the module's `folders`: for what is written anywhere (the tasks of every note).
   */
  anywhere?: true
  /**
   * What the menu lists, made each time it opens; nothing is read here. `data`: what `read` gave
   * last; null until a read succeeds, and without `read`.
   */
  entries(context: ModuleMenuContext<L>, data: D | null): readonly MenuBarEntry[]
}

/**
 * A quiet number beside the module's area in the navigation (and on its top item in the menu bar):
 * what waits for the person today. Read in the background while a vault is open: at once; a few
 * seconds after a change of the index (in the module's `folders`, or in any folder with
 * `anywhere`); at once when the event log changes, with `log`; and when the day turns. Zero,
 * unknown and a failed read show nothing.
 */
export interface ModuleCount {
  read(source: ModuleMenuSource, today: string): Promise<number>
  /** What the number adds to the area's name for a screen reader: "3 tarefas para hoje". */
  spoken(count: number): string
  log?: true
  anywhere?: true
}

/**
 * What a module mounts around the shell while a vault is open: state its screen, its commands and
 * the modules after it read. The shell's own hosts sit outside, so they never read it.
 */
export interface ModuleProvider {
  /** Imported with the definition, so it stays light: the area's heavy code loads inside it. */
  Provider: ComponentType<{ children: ReactNode }>
  /** Modules whose provider this one reads: each must come before this module in the list. */
  needs?: readonly string[]
}

export interface TourStep {
  title: string
  text: string
  target: string | null
  optional?: boolean
}

export interface ModuleDefinition<L = unknown> {
  /** Also the area id in the vault's navigation layout: `^[a-z][a-z0-9-]{0,39}$`. */
  id: string
  label: string
  route?: ModuleRoute<L>
  /** Mounted around the shell, in list order (the first outermost). */
  provider?: ModuleProvider
  nav?: {
    group: NavGroupId
    order: number
    icon: ModuleIcon
    /**
     * Its balloon in the opening shown once after a vault is created: at `order` among the app's
     * (10, 20, …), saying in a line what the area is for. Without it, the opening leaves it out.
     */
    opening?: { order: number; text: string }
    count?: ModuleCount
  }
  /** Its menu in the menu bar, loaded when the bar is shown; without it, one item to the area. */
  menu?: () => Promise<{ menu: ModuleMenu<L, unknown> }>
  commands?: readonly CommandSpec<L>[]
  create?: readonly CreateEntry[]
  tour?: { steps: readonly TourStep[] }
  /** Rows the module adds to sections of Configurações that already exist. */
  settings?: readonly SettingsRowSpec[]
  /** Blocks the module adds to Início. */
  home?: readonly HomeBlockSpec[]
  /** What the module puts in the app's slots (a note accessory, a fenced block…), by key. */
  slots?: readonly SlotContribution[]
  /** Top folders of the vault that are this module's: a file inside one is shown under its area. */
  folders?: readonly string[]
}

/**
 * A module whose location type is no longer known: what lists, the registry and the shell hold.
 * Only `defineModule` makes one.
 */
export type AnyModule = ModuleDefinition

/**
 * Declares a module, checking its parts against one location type `L`, and gives it to the lists.
 *
 * This is the single place where `L` is erased. `ModuleDefinition<L>` is invariant in `L` (`parse`
 * gives one, `format`, the screen and the commands take one), so a definition for a particular `L`
 * is not a `ModuleDefinition<unknown>` to the compiler. Erasing is sound because of the invariant
 * every consumer keeps: a location only travels from a module's own `parse` (or `here`) back into
 * the same module's `format`, `recentKey`, `startsTour`, `Screen` or command, never into another
 * module's.
 */
export function defineModule<L>(definition: ModuleDefinition<L>): AnyModule {
  return definition as unknown as AnyModule
}

/** The first segment of the module's URLs, or null when it has no route. */
export function moduleSlug(definition: AnyModule): string | null {
  if (definition.route === undefined) return null
  return definition.route.location.slug ?? definition.id
}

/** The sections of Configurações, in the order of their tabs; modules add rows, never sections. */
export const SETTINGS_SECTION_IDS = [
  'aparencia',
  'acessibilidade',
  'revisao',
  'musica',
  'dados',
  'sobre',
] as const
export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number]

/** A row a module adds to a section of Configurações: a title and a line beside its control. */
export interface SettingsRowSpec {
  /** Unique within the module; '<module>:<id>' keys the row. */
  id: string
  section: SettingsSectionId
  /** Its place among the section's rows; the app's own rows are at 10, 20, 30… */
  order: number
  title: string
  text: string
  /** The control inside the row's panel. Loaded when the section shows, never with the definition. */
  load(): Promise<{ Row: ComponentType }>
}

/** A block a module adds to Início, which "Organizar Início" shows, hides and orders. */
export interface HomeBlockSpec {
  /** What the vault keeps in home.blocks: '<module>' or '<module>-<name>'. Never changes once released. */
  id: string
  /** Its name in "Organizar Início". */
  label: string
  /** Its place among Início's blocks by default; the app's own are at 10, 20, … */
  order: number
  /** Loaded when Início shows it, never with the definition. */
  load(): Promise<{ Block: ComponentType }>
}
