import { useSyncExternalStore, type ComponentType } from 'react'
import {
  moduleSlug,
  SETTINGS_SECTION_IDS,
  type AnyModule,
  type CommandSpec,
  type HomeBlockSpec,
  type ModuleMenu,
  type ModuleProvider,
  type ScreenProps,
  type SettingsRowSpec,
} from './module'
import type { Slot } from './slots'

// The module registry: the list of module definitions the app runs with, checked once, and the
// lookups the shell needs (a module by id, by URL segment; the declared commands in order). The
// shell installs its list at start; tests install a probe module and take it away again.

/** The rule the vault's navigation layout already imposes on an area id; URL segments follow it. */
const NAME = /^[a-z][a-z0-9-]{0,39}$/

/** What the shell keeps for itself: its own URL segments and its own areas. */
export interface ReservedNames {
  slugs: readonly string[]
  areas: readonly string[]
  /** The ids of Início's own blocks (what the vault keeps in home.blocks); none when absent. */
  blocks?: readonly string[]
  /** The keys the app fills itself, by slot id; none when absent. */
  slotKeys?: Readonly<Record<string, readonly string[]>>
  /** The top folders of the vault the app's own areas keep; none when absent. */
  folders?: readonly string[]
}

const NOTHING_RESERVED: ReservedNames = { slugs: [], areas: [] }

/** A declared command with the module that declared it. */
export interface ModuleCommand {
  module: AnyModule
  command: CommandSpec<unknown>
}

export interface ModuleRegistry {
  /** The definitions in the order they were given: the order of the navigation and the palette. */
  readonly modules: readonly AnyModule[]
  /** Every module's commands, module by module in list order, each in its declared order. */
  readonly commands: readonly ModuleCommand[]
  /** Every module's rows in Configurações, module by module in list order, as declared. */
  readonly settings: readonly ModuleSettingsRow[]
  /** Every module's blocks of Início, module by module in list order, as declared. */
  readonly home: readonly ModuleHomeBlock[]
  /** The modules' providers in list order: the first is mounted outermost. */
  readonly providers: readonly ModuleProviderEntry[]
  /** What the modules put in a slot, by key, each with its module, in list order. */
  slot<T>(slot: Slot<T>): ReadonlyMap<string, SlotEntry<T>>
  byId(id: string): AnyModule | undefined
  /** The module whose URLs start with this segment; only modules with a route have one. */
  bySlug(slug: string): AnyModule | undefined
  /** The module that owns this top folder of the vault (compared in lower case). */
  byFolder(top: string): AnyModule | undefined
}

/** A module's provider with the module that declared it. */
export interface ModuleProviderEntry {
  module: AnyModule
  provider: ModuleProvider
}

/** A declared row of Configurações with the module that declared it. */
export interface ModuleSettingsRow {
  module: AnyModule
  row: SettingsRowSpec
}

function refuse(definition: AnyModule, rule: string): never {
  throw new Error(`module "${definition.id}": ${rule}`)
}

function checkSettingsRow(
  definition: AnyModule,
  row: SettingsRowSpec,
  taken: ReadonlySet<string>,
): void {
  const name = `the settings row "${row.id}"`
  if (!NAME.test(row.id)) refuse(definition, `${name} must match ${NAME.source}`)
  if (taken.has(row.id)) refuse(definition, `${name} is declared twice`)
  // Read as plain strings: the declaration comes from a module, the check holds it to the list.
  if (!(SETTINGS_SECTION_IDS as readonly string[]).includes(row.section)) {
    refuse(definition, `${name} is in "${row.section}", which is not a section of the settings`)
  }
  if (typeof row.order !== 'number' || !Number.isFinite(row.order)) {
    refuse(definition, `${name} needs a finite order`)
  }
  if (row.title.trim() === '' || row.text.trim() === '') {
    refuse(definition, `${name} needs a title and a text`)
  }
}

/** A declared block of Início with the module that declared it. */
export interface ModuleHomeBlock {
  module: AnyModule
  block: HomeBlockSpec
}

/** The rule the vault keeps for an id in home.blocks (see '@/vault/home-layout'). */
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/

function checkHomeBlock(
  definition: AnyModule,
  block: HomeBlockSpec,
  taken: ReadonlySet<string>,
  reserved: readonly string[],
): void {
  const { id } = definition
  const name = `the block "${block.id}"`
  if (!BLOCK_ID.test(block.id)) refuse(definition, `${name} must match ${BLOCK_ID.source}`)
  const owned =
    block.id === id || (block.id.startsWith(`${id}-`) && block.id.length > id.length + 1)
  if (!owned) refuse(definition, `${name} must be "${id}" or "${id}-<name>"`)
  if (reserved.includes(block.id)) refuse(definition, `${name} is one of Início’s own`)
  if (taken.has(block.id)) refuse(definition, `${name} is declared twice`)
  if (typeof block.order !== 'number' || !Number.isFinite(block.order)) {
    refuse(definition, `${name} needs a finite order`)
  }
  if (block.label.trim() === '') refuse(definition, `${name} needs a label`)
}

/** Each module a provider reads is mounted outside it: one with a provider, earlier in the list. */
function checkNeeds(
  definition: AnyModule,
  provider: ModuleProvider,
  definitions: readonly AnyModule[],
  earlier: readonly ModuleProviderEntry[],
): void {
  for (const needed of provider.needs ?? []) {
    const name = `its provider needs "${needed}"`
    if (needed === definition.id) refuse(definition, `${name}, which is this module`)
    const other = definitions.find((candidate) => candidate.id === needed)
    if (other === undefined) refuse(definition, `${name}, which is not a module of the set`)
    if (other.provider === undefined) refuse(definition, `${name}, which has no provider`)
    if (!earlier.some((entry) => entry.module === other)) {
      refuse(definition, `${name}, which must come before it in the list`)
    }
  }
}

/** A value a module put in a slot, with the module. */
export interface SlotEntry<T> {
  module: AnyModule
  value: T
}

const NO_SLOT_ENTRIES: ReadonlyMap<string, SlotEntry<unknown>> = new Map()

/** A top folder of the vault a module declares: one name of the rule, no one else's. */
function checkFolder(
  definition: AnyModule,
  folder: string,
  taken: ReadonlyMap<string, AnyModule>,
  reserved: readonly string[],
): void {
  const name = `the folder "${folder}"`
  if (!NAME.test(folder)) refuse(definition, `${name} must match ${NAME.source}`)
  if (reserved.includes(folder)) refuse(definition, `${name} is the app’s`)
  const holder = taken.get(folder)
  if (holder === definition) refuse(definition, `${name} is declared twice`)
  if (holder !== undefined) refuse(definition, `${name} belongs to "${holder.id}"`)
}

/** Checks the set and builds its lookups; throws, naming the module and the rule, when invalid. */
export function createModuleRegistry(
  definitions: readonly AnyModule[],
  reserved: ReservedNames,
): ModuleRegistry {
  const byId = new Map<string, AnyModule>()
  const bySlug = new Map<string, AnyModule>()
  const commandIds = new Set<string>()
  const navOrders = new Map<string, AnyModule>()
  const commands: ModuleCommand[] = []
  const settings: ModuleSettingsRow[] = []
  const blockIds = new Set<string>()
  const slots = new Map<string, Map<string, SlotEntry<unknown>>>()
  const home: ModuleHomeBlock[] = []
  const providers: ModuleProviderEntry[] = []
  const byFolder = new Map<string, AnyModule>()

  for (const definition of definitions) {
    const { id } = definition
    if (!NAME.test(id)) refuse(definition, `the id must match ${NAME.source}`)
    if (byId.has(id)) refuse(definition, 'the id is used by another module')
    if (reserved.areas.includes(id)) refuse(definition, 'the id is already an area of the app')
    byId.set(id, definition)

    const slug = moduleSlug(definition)
    if (slug !== null) {
      if (!NAME.test(slug)) {
        refuse(definition, `the URL segment "${slug}" must match ${NAME.source}`)
      }
      if (bySlug.has(slug)) {
        refuse(definition, `the URL segment "${slug}" is used by another module`)
      }
      if (reserved.slugs.includes(slug)) {
        refuse(definition, `the URL segment "${slug}" is reserved by the app`)
      }
      bySlug.set(slug, definition)
    }

    const own = definition.commands ?? []
    for (const command of own) {
      const namespaced =
        (command.id.startsWith(`${id}.`) && command.id.length > id.length + 1) ||
        command.id === `nav.${id}`
      if (!namespaced) {
        refuse(definition, `the command "${command.id}" must be "${id}.<name>" or "nav.${id}"`)
      }
      if (commandIds.has(command.id)) {
        refuse(definition, `the command "${command.id}" is declared twice`)
      }
      commandIds.add(command.id)
      commands.push({ module: definition, command })
    }

    for (const entry of definition.create ?? []) {
      if (!own.some((command) => command.id === entry.command)) {
        refuse(
          definition,
          `the create entry "${entry.label}" runs "${entry.command}", which is not a command of this module`,
        )
      }
    }

    if (definition.nav !== undefined) {
      const { group, order } = definition.nav
      const key = `${group} ${String(order)}`
      const holder = navOrders.get(key)
      if (holder !== undefined) {
        refuse(
          definition,
          `the order ${String(order)} of the group "${group}" is taken by "${holder.id}"`,
        )
      }
      navOrders.set(key, definition)
      const opening = definition.nav.opening
      if (opening !== undefined) {
        const name = 'its balloon in the opening'
        if (typeof opening.order !== 'number' || !Number.isFinite(opening.order)) {
          refuse(definition, `${name} needs a finite order`)
        }
        if (opening.text.trim() === '') refuse(definition, `${name} needs a text`)
      }
    }

    const rowIds = new Set<string>()
    for (const row of definition.settings ?? []) {
      checkSettingsRow(definition, row, rowIds)
      rowIds.add(row.id)
      settings.push({ module: definition, row })
    }

    for (const block of definition.home ?? []) {
      checkHomeBlock(definition, block, blockIds, reserved.blocks ?? [])
      blockIds.add(block.id)
      home.push({ module: definition, block })
    }

    for (const { slot, key, value } of definition.slots ?? []) {
      const name = `the key "${key}" of the slot "${slot.id}"`
      if (!NAME.test(key)) refuse(definition, `${name} must match ${NAME.source}`)
      if (reserved.slotKeys?.[slot.id]?.includes(key) === true) {
        refuse(definition, `${name} is the app’s own`)
      }
      const filled = slots.get(slot.id) ?? new Map<string, SlotEntry<unknown>>()
      const holder = filled.get(key)?.module
      if (holder === definition) refuse(definition, `${name} is declared twice`)
      if (holder !== undefined) refuse(definition, `${name} is taken by "${holder.id}"`)
      filled.set(key, { module: definition, value })
      slots.set(slot.id, filled)
    }

    if (definition.provider !== undefined) {
      checkNeeds(definition, definition.provider, definitions, providers)
      providers.push({ module: definition, provider: definition.provider })
    }

    for (const folder of definition.folders ?? []) {
      checkFolder(definition, folder, byFolder, reserved.folders ?? [])
      byFolder.set(folder, definition)
    }
  }

  return {
    modules: Object.freeze([...definitions]),
    commands: Object.freeze(commands),
    settings: Object.freeze(settings),
    home: Object.freeze(home),
    providers: Object.freeze(providers),
    slot: <T>(slot: Slot<T>) =>
      (slots.get(slot.id) ?? NO_SLOT_ENTRIES) as ReadonlyMap<string, SlotEntry<T>>,
    byId: (id) => byId.get(id),
    bySlug: (slug) => bySlug.get(slug),
    byFolder: (top) => byFolder.get(top.toLowerCase()),
  }
}

const EMPTY = createModuleRegistry([], NOTHING_RESERVED)

/** Installed registries, latest last; the latest is the one in use. */
let installed: readonly ModuleRegistry[] = []
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) listener()
}

/**
 * Puts the set in use (after checking it against what the app reserves) until the returned function
 * is called. Undoing an install that is no longer the latest leaves the latest in use.
 */
export function installModules(
  definitions: readonly AnyModule[],
  reserved: ReservedNames = NOTHING_RESERVED,
): () => void {
  const registry = createModuleRegistry(definitions, reserved)
  installed = [...installed, registry]
  emit()
  let active = true
  return () => {
    if (!active) return
    active = false
    installed = installed.filter((entry) => entry !== registry)
    emit()
  }
}

/** The registry in use; the same object until an install or an undo changes it. */
export function getModules(): ModuleRegistry {
  return installed.at(-1) ?? EMPTY
}

export function subscribeModules(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The registry in use; re-renders when it changes. */
export function useModules(): ModuleRegistry {
  return useSyncExternalStore(subscribeModules, getModules, getModules)
}

interface LoadedRoute {
  Screen: ComponentType<ScreenProps<unknown>>
}

const loads = new WeakMap<AnyModule, Promise<LoadedRoute>>()

/** Keeps the promise; forgets it when the load fails, so the next try loads again. */
export function loadModuleRoute(definition: AnyModule): Promise<LoadedRoute> {
  const kept = loads.get(definition)
  if (kept !== undefined) return kept
  const route = definition.route
  if (route === undefined) {
    return Promise.reject(new Error(`module "${definition.id}": it has no route to load`))
  }
  // A load that throws instead of rejecting is a failure like any other.
  const loading = new Promise<LoadedRoute>((resolve) => {
    resolve(route.load())
  }).catch((error: unknown) => {
    if (loads.get(definition) === loading) loads.delete(definition)
    throw error
  })
  loads.set(definition, loading)
  return loading
}

/**
 * The promise kept for `key`, or a new one from `load`; a failed load is forgotten, so the next try
 * loads again. A load that throws instead of rejecting is a failure like any other.
 */
function keptLoad<K extends object, T>(
  loads: WeakMap<K, Promise<T>>,
  key: K,
  load: () => Promise<T>,
): Promise<T> {
  const kept = loads.get(key)
  if (kept !== undefined) return kept
  const loading = new Promise<T>((resolve) => {
    resolve(load())
  }).catch((error: unknown) => {
    if (loads.get(key) === loading) loads.delete(key)
    throw error
  })
  loads.set(key, loading)
  return loading
}

interface LoadedSettingsRow {
  Row: ComponentType
}

const rowLoads = new WeakMap<SettingsRowSpec, Promise<LoadedSettingsRow>>()

/** Keeps the promise per row; forgets it when the load fails, so the next try loads again. */
export function loadSettingsRow(entry: ModuleSettingsRow): Promise<LoadedSettingsRow> {
  const { row } = entry
  return keptLoad(rowLoads, row, () => row.load())
}

interface LoadedHomeBlock {
  Block: ComponentType
}

const blockLoads = new WeakMap<HomeBlockSpec, Promise<LoadedHomeBlock>>()

/** Keeps the promise per block; forgets it when the load fails, so the next try loads again. */
export function loadHomeBlock(entry: ModuleHomeBlock): Promise<LoadedHomeBlock> {
  const { block } = entry
  return keptLoad(blockLoads, block, () => block.load())
}

const menus = new WeakMap<AnyModule, Promise<ModuleMenu<unknown, unknown>>>()

/** Keeps the promise; forgets it when the load fails, so the next try loads again. */
export function loadModuleMenu(definition: AnyModule): Promise<ModuleMenu<unknown, unknown>> {
  const kept = menus.get(definition)
  if (kept !== undefined) return kept
  const load = definition.menu
  if (load === undefined) {
    return Promise.reject(new Error(`module "${definition.id}": it has no menu to load`))
  }
  // A load that throws instead of rejecting is a failure like any other.
  const loading = new Promise<{ menu: ModuleMenu<unknown, unknown> }>((resolve) => {
    resolve(load())
  }).then(
    (loaded) => loaded.menu,
    (error: unknown) => {
      if (menus.get(definition) === loading) menus.delete(definition)
      throw error
    },
  )
  menus.set(definition, loading)
  return loading
}
