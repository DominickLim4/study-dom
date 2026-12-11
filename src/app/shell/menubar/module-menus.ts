import { useEffect, useMemo, useState } from 'react'
import { loadModuleMenu, useModules, type AnyModule, type ModuleMenu } from '@/kernel'
import type { NavLayout } from '@/app/shell/nav-model'

// The menus of the modules in the menu bar. Their code comes when the bar is shown (this file is
// part of the bar's own code, which the sidebar's people never load), and again when the modules
// change; never with the modules' definitions. A menu that has not arrived, or could not, leaves
// its area with one item that goes to it (see menus.ts): a failure is not shown.

/** The menus of the modules whose area the bar shows, each from when its code arrives. */
export function useModuleMenus(layout: NavLayout): ReadonlyMap<string, ModuleMenu<unknown>> {
  const modules = useModules()
  // By definition, not by id: a module installed again under the same id brings its own menu.
  const [loaded, setLoaded] = useState<ReadonlyMap<AnyModule, ModuleMenu<unknown>>>(new Map())

  const shown = useMemo(
    () =>
      layout.groups
        .flatMap((group) => group.items)
        .flatMap((id) => {
          const definition = modules.byId(id)
          return definition?.menu === undefined ? [] : [definition]
        }),
    [layout, modules],
  )

  useEffect(() => {
    let alive = true
    for (const definition of shown) {
      loadModuleMenu(definition).then(
        (menu) => {
          if (!alive) return
          setLoaded((before) =>
            before.get(definition) === menu ? before : new Map(before).set(definition, menu),
          )
        },
        // The area keeps its one item; the next time the bar's areas change, it is tried again.
        () => undefined,
      )
    }
    return () => {
      alive = false
    }
  }, [shown])

  return useMemo(() => {
    const menus = new Map<string, ModuleMenu<unknown>>()
    for (const definition of shown) {
      const menu = loaded.get(definition)
      if (menu !== undefined) menus.set(definition.id, menu)
    }
    return menus
  }, [loaded, shown])
}
