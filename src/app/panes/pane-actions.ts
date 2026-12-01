import { useMemo } from 'react'
import type { VaultPath } from '@/platform/types'
import { useNotesHost } from '@/app/notes-host'
import type { Route } from '@/app/router'
import { useAnnounce } from '@/app/shell/Announcer'
import { strings } from '@/app/strings'
import {
  closePane,
  focusPane,
  openBeside,
  paneById,
  setRoute,
  toggleMaximize,
  type PaneLayout,
} from './layout'
import { addHistoryEntry, usePanes } from './panes-host'

export interface PaneActions {
  /**
   * Opens `route` beside the focused pane. A note already open in another pane is shown there
   * instead (one tab per note); a note open in the focused pane moves to the new pane. A drawing
   * a pane already shows is focused there.
   */
  openBeside: (route: Route) => Promise<void>
  /**
   * Closes a pane. Its notes are saved first; any whose text could not be saved go to the pane
   * that takes the focus, which shows the first of them. Nothing unsaved is dropped.
   */
  close: (id: string) => Promise<void>
  toggleMaximize: (id: string) => void
  /** A pane was asked to show `path`, which the tab group `group` has: show it there. */
  reveal: (from: string, path: VaultPath, group: string) => void
}

const RECENT: Route = { name: 'notes', resume: false }

function noteOrList(path: VaultPath | null): Route {
  return path === null ? RECENT : { name: 'note', path }
}

export function usePaneActions(): PaneActions {
  const { store } = usePanes()
  const { ensure, loaded } = useNotesHost()
  const announce = useAnnounce()

  return useMemo<PaneActions>(() => {
    const update = (change: (layout: PaneLayout) => PaneLayout) => {
      store.update(change)
    }
    return {
      async openBeside(route) {
        if (route.name === 'drawing') {
          // One editor per drawing: a pane that shows it already takes the focus instead.
          const layout = store.getSnapshot()
          const shown = layout.panes.find(
            (pane) => pane.route.name === 'drawing' && pane.route.path === route.path,
          )
          if (shown !== undefined) {
            if (shown.id !== layout.focused) update((current) => focusPane(current, shown.id))
            return
          }
        }
        if (route.name !== 'note') {
          addHistoryEntry()
          update((layout) => openBeside(layout, route))
          return
        }
        const { runtime } = loaded ?? (await ensure())
        const { workspace } = runtime
        const holder = workspace.groupOf(route.path)
        const layout = store.getSnapshot()
        if (holder !== null && paneById(layout, holder) !== undefined) {
          if (holder !== layout.focused) {
            update((current) => setRoute(focusPane(current, holder), holder, route))
            return
          }
          // The note leaves this pane for a new one, buffer and all. Its tab moves first, so the
          // new pane is where the note is when the address changes.
          const created = openBeside(layout, route).focused
          if (created === holder) return
          workspace.moveTab(route.path, created)
          const rest = noteOrList(workspace.group(holder).active)
          addHistoryEntry()
          update((current) => setRoute(openBeside(current, route), holder, rest))
          return
        }
        addHistoryEntry()
        update((current) => openBeside(current, route))
      },

      async close(id) {
        const before = store.getSnapshot()
        if (before.panes.length < 2 || paneById(before, id) === undefined) return
        const into = closePane(before, id).focused
        const workspace = loaded?.runtime.workspace ?? null
        const moved = workspace === null ? [] : (await workspace.closeGroup(id, into)).moved
        const after = closePane(store.getSnapshot(), id)
        // The layout may have changed while the notes were saving: follow it.
        if (workspace !== null && after.focused !== into) {
          for (const path of moved) workspace.moveTab(path, after.focused)
        }
        const first = moved[0]
        update((layout) => {
          const next = closePane(layout, id)
          return first === undefined ? next : setRoute(next, next.focused, noteOrList(first))
        })
        if (moved.length > 0) announce(strings.panes.movedHere(moved.length), 'negative')
      },

      toggleMaximize(id) {
        update((layout) => toggleMaximize(layout, id))
      },

      reveal(from, path, group) {
        const workspace = loaded?.runtime.workspace
        if (workspace === undefined) return
        const layout = store.getSnapshot()
        if (paneById(layout, group) === undefined) {
          // Left in a group no pane shows any more: the note comes to this pane.
          workspace.moveTab(path, from)
          return
        }
        const route: Route = { name: 'note', path }
        update((current) => {
          const back = setRoute(current, from, noteOrList(workspace.group(from).active))
          return current.focused === from
            ? setRoute(focusPane(back, group), group, route)
            : setRoute(back, group, route)
        })
      },
    }
  }, [announce, ensure, loaded, store])
}
