import { useSyncExternalStore } from 'react'
import type { AnyModule } from './module'

export interface Command {
  id: string
  title: string
  group?: string
  /** For example 'Mod+K'; Mod is ⌘ on Apple platforms and Ctrl elsewhere. */
  shortcut?: string
  /** Extra words the palette matches on. */
  keywords?: string[]
  /** Kept out of the palette list; still reachable by its shortcut. */
  hidden?: boolean
  run(): void | Promise<void>
  /** The command is offered (and its shortcut works) only while this holds. */
  when?(): boolean
}

let registered: readonly Command[] = []
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) listener()
}

/** Adds commands until the returned function is called. Ids are unique across the app. */
export function registerCommands(commands: Command[]): () => void {
  for (const command of commands) {
    if (registered.some((existing) => existing.id === command.id)) {
      throw new Error(`a command with id "${command.id}" is already registered`)
    }
  }
  const added = [...commands]
  registered = [...registered, ...added]
  emit()
  let active = true
  return () => {
    if (!active) return
    active = false
    registered = registered.filter((command) => !added.includes(command))
    emit()
  }
}

/**
 * Commands a module adds while something of it is mounted (a list that follows its state), until
 * the returned function is called. Each id must be the module's ('<id>.…'); the group is the
 * module's label unless the command names one.
 */
export function registerModuleCommands(
  definition: AnyModule,
  commands: readonly Command[],
): () => void {
  const { id } = definition
  for (const command of commands) {
    if (!command.id.startsWith(`${id}.`) || command.id.length === id.length + 1) {
      throw new Error(`module "${id}": the command "${command.id}" must be "${id}.<name>"`)
    }
  }
  return registerCommands(
    commands.map((command) => ({ ...command, group: command.group ?? definition.label })),
  )
}

export function getCommands(): readonly Command[] {
  return registered
}

export function subscribeCommands(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function isAvailable(command: Command): boolean {
  return command.when?.() ?? true
}

/** Runs the command with `id` if it is registered and available now; false otherwise. */
export function runCommand(id: string): boolean {
  const command = registered.find((candidate) => candidate.id === id)
  if (command === undefined || !isAvailable(command)) return false
  void command.run()
  return true
}

let lastKeyboardRun: { id: string; at: number } | null = null

/** A key press ran the command `id` (the global shortcuts note it). */
export function noteRanFromKeyboard(id: string, at: number = performance.now()): void {
  lastKeyboardRun = { id, at }
}

/**
 * Whether a key press ran the command `id` within the last `ms`: the system's menu bar, whose
 * items carry the same keys, then knows the press was already taken.
 */
export function ranFromKeyboardWithin(
  id: string,
  ms: number,
  now: number = performance.now(),
): boolean {
  return lastKeyboardRun?.id === id && now - lastKeyboardRun.at <= ms
}

/** Every registered command; re-renders when commands are added or removed. */
export function useCommands(): Command[] {
  return useSyncExternalStore(subscribeCommands, getCommands, getCommands) as Command[]
}
