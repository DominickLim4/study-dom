import { useEffect } from 'react'
import {
  focusedPlace,
  registerCommands,
  useModules,
  type AnyModule,
  type Command,
  type CommandSpec,
} from '@/kernel'
import { strings } from './strings'

// The commands the installed modules declare, in the palette: module by module in the list's
// order, each in its declared order. A module's command is grouped under "Navegação" when it says
// so, else under the module's name, and learns where its module is shown in the focused pane.

/** The module's location in the focused pane, when the pane shows this module; null otherwise. */
function hereOf(definition: AnyModule): unknown {
  const place = focusedPlace()
  const location = definition.route?.location
  if (place?.name !== 'module' || place.module !== definition.id || location === undefined) {
    return null
  }
  return location.parse(place.path ?? [], place.query ?? '')
}

function commandOf(definition: AnyModule, spec: CommandSpec<unknown>): Command {
  // Everything else a command says goes to the registry as written (`area`, which the navigation
  // reads, rides along unused).
  return {
    ...spec,
    group: spec.group === 'navigation' ? strings.commands.groups.navigation : definition.label,
    run: () =>
      spec.run({
        here: () => hereOf(definition),
      }),
  }
}

/** Registers the installed modules' commands while the shell is shown. */
export function useModuleCommands(): void {
  const modules = useModules()
  useEffect(
    () =>
      registerCommands(modules.commands.map(({ module, command }) => commandOf(module, command))),
    [modules],
  )
}
