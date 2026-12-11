import { useEffect, useMemo, useState } from 'react'
import { loadModuleMenu, useModules, type AnyModule, type ModuleMenu } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useVaultIndex } from '@/session'
import { pathKey, trackIndexChanges, type VaultIndex } from '@/vault'
import type { NavLayout } from '@/app/shell/nav-model'
import { EVERY_MS } from './data'

// The menus of the modules in the menu bar. Their code comes when the bar is shown (this file is
// part of the bar's own code, which the sidebar's people never load), and again when the modules
// change; never with the modules' definitions. A menu that has not arrived, or could not, leaves
// its area with one item that goes to it (see menus.ts): a failure is not shown.

/** The menus of the modules whose area the bar shows, each from when its code arrives. */
export function useModuleMenus(
  layout: NavLayout,
): ReadonlyMap<string, ModuleMenu<unknown, unknown>> {
  const modules = useModules()
  // By definition, not by id: a module installed again under the same id brings its own menu.
  const [loaded, setLoaded] = useState<ReadonlyMap<AnyModule, ModuleMenu<unknown, unknown>>>(
    new Map(),
  )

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
    const menus = new Map<string, ModuleMenu<unknown, unknown>>()
    for (const definition of shown) {
      const menu = loaded.get(definition)
      if (menu !== undefined) menus.set(definition.id, menu)
    }
    return menus
  }, [loaded, shown])
}

/** Whether a change at these paths may change what a module keeping `folders` reads. */
export function touchesFolders(paths: readonly VaultPath[], folders: readonly string[]): boolean {
  // None known, or the whole vault: every module's.
  if (paths.length === 0 || paths.includes('')) return true
  return paths.some((path) => folders.includes(pathKey(path.split('/')[0] ?? '')))
}

type Menu = ModuleMenu<unknown, unknown>

const NOTHING_READ: ReadonlyMap<Menu, unknown> = new Map()

/**
 * What each module's menu read (its `read`), by module, while the bar is shown: read once the
 * menu's code arrives, and again, a few seconds later, after a change in one of the module's
 * folders; a menu with `log` also at once when the event log changes (`logVersion`, which only
 * grows). A read that fails keeps what the menu had; a module whose menu read nothing yet is left
 * out (its menu is given null).
 */
export function useModuleMenuData(
  menus: ReadonlyMap<string, Menu>,
  logVersion: number,
): ReadonlyMap<string, unknown> {
  const modules = useModules()
  const index = useVaultIndex()
  const vault = useOpenVault()
  const [state, setState] = useState<{
    index: VaultIndex
    fs: unknown
    data: ReadonlyMap<Menu, unknown>
  } | null>(null)

  useEffect(() => {
    if (index === null) return undefined
    const readers: { menu: Menu; folders: readonly string[] }[] = []
    for (const [id, menu] of menus) {
      if (menu.read !== undefined) readers.push({ menu, folders: modules.byId(id)?.folders ?? [] })
    }
    if (readers.length === 0) return undefined
    const fs = vault.fs
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const pending = new Set<(typeof readers)[number]>()
    const run = (list: Iterable<(typeof readers)[number]>) => {
      for (const reader of list) {
        // A read that throws instead of rejecting is a failure like any other.
        new Promise<unknown>((resolve) => {
          resolve(reader.menu.read?.({ fs, index }))
        }).then(
          (value) => {
            if (!alive) return
            setState((previous) => {
              const kept =
                previous?.index === index && previous.fs === fs ? previous.data : NOTHING_READ
              return { index, fs, data: new Map(kept).set(reader.menu, value) }
            })
          },
          // The menu keeps what it showed; the area's screen says what failed.
          () => undefined,
        )
      }
    }
    run(readers)
    const changes = trackIndexChanges()
    const stop = index.subscribe((event) => {
      if (!changes(event)) return
      const touched = readers.filter((reader) => touchesFolders(event.changed, reader.folders))
      if (touched.length === 0) return
      for (const reader of touched) pending.add(reader)
      timer ??= setTimeout(() => {
        timer = null
        const due = [...pending]
        pending.clear()
        run(due)
      }, EVERY_MS)
    })
    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      stop()
    }
  }, [index, menus, modules, vault])

  // The log changed (an attempt, a review): the menus that read it, read again.
  useEffect(() => {
    if (index === null || logVersion === 0) return undefined
    const fs = vault.fs
    let alive = true
    for (const menu of menus.values()) {
      if (menu.read === undefined || menu.log !== true) continue
      new Promise<unknown>((resolve) => {
        resolve(menu.read?.({ fs, index }))
      }).then(
        (value) => {
          if (!alive) return
          setState((previous) =>
            previous?.index === index && previous.fs === fs
              ? { index, fs, data: new Map(previous.data).set(menu, value) }
              : previous,
          )
        },
        () => undefined,
      )
    }
    return () => {
      alive = false
    }
    // Only a change of the log reads again here; the menus' own arrival is read above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logVersion])

  return useMemo(() => {
    const data =
      state !== null && state.index === index && state.fs === vault.fs ? state.data : NOTHING_READ
    const byModule = new Map<string, unknown>()
    for (const [id, menu] of menus) {
      if (data.has(menu)) byModule.set(id, data.get(menu))
    }
    return byModule
  }, [index, menus, state, vault])
}
