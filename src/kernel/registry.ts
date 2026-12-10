import { useSyncExternalStore, type ComponentType } from 'react'
import { moduleSlug, type AnyModule, type CommandSpec, type ScreenProps } from './module'

// The module registry: the list of module definitions the app runs with, checked once, and the
// lookups the shell needs (a module by id, by URL segment; the declared commands in order). The
// shell installs its list at start; tests install a probe module and take it away again.

/** The rule the vault's navigation layout already imposes on an area id; URL segments follow it. */
const NAME = /^[a-z][a-z0-9-]{0,39}$/

/** What the shell keeps for itself: its own URL segments and its own areas. */
export interface ReservedNames {
  slugs: readonly string[]
  areas: readonly string[]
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
  byId(id: string): AnyModule | undefined
  /** The module whose URLs start with this segment; only modules with a route have one. */
  bySlug(slug: string): AnyModule | undefined
}

function refuse(definition: AnyModule, rule: string): never {
  throw new Error(`module "${definition.id}": ${rule}`)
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
    }
  }

  return {
    modules: Object.freeze([...definitions]),
    commands: Object.freeze(commands),
    byId: (id) => byId.get(id),
    bySlug: (slug) => bySlug.get(slug),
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
