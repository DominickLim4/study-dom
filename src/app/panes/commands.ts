import { useEffect } from 'react'
import { registerCommands } from '@/app/commands/registry'
import { useNotesHost } from '@/app/notes-host'
import { strings } from '@/app/strings'
import { focusPane, movePane, neighbor, type Direction } from './layout'
import { usePaneActions } from './pane-actions'
import { usePaneLayout, usePanes } from './panes-host'
import { focusInto } from './Workspace'

// Every pane action is a palette command. None has a keyboard shortcut: no combination could be
// confirmed free in Chrome, Safari, Edge and Firefox on both macOS and Windows.

const DIRECTIONS: readonly Direction[] = ['left', 'right', 'up', 'down']

/** The pane commands of the palette. */
export function usePaneCommands(): void {
  const panes = usePanes()
  const actions = usePaneActions()
  const maximized = usePaneLayout().maximized !== null

  useEffect(() => {
    const { store, capacity } = panes
    const get = () => store.getSnapshot()
    const group = strings.commands.groups.panes
    const titles = strings.commands.panes
    const several = () => get().panes.length > 1
    const hasNeighbor = (direction: Direction) =>
      neighbor(get(), get().focused, direction, capacity) !== null
    return registerCommands([
      {
        id: 'panes.new',
        title: titles.new,
        group,
        keywords: ['painel', 'dividir', 'lado', 'split', 'pane'],
        run: async () => {
          await actions.openBeside({ name: 'notes', resume: false })
          focusInto(get().focused)
        },
      },
      {
        id: 'panes.close',
        title: titles.close,
        group,
        keywords: ['painel', 'fechar', 'pane'],
        run: async () => {
          await actions.close(get().focused)
          focusInto(get().focused)
        },
        when: several,
      },
      {
        id: 'panes.maximize',
        title: maximized ? titles.restore : titles.maximize,
        group,
        keywords: ['painel', 'maximizar', 'restaurar', 'tela cheia', 'zoom'],
        run: () => {
          actions.toggleMaximize(get().focused)
          focusInto(get().focused)
        },
        when: () => several() && capacity > 1,
      },
      {
        id: 'panes.focus.next',
        title: titles.focusNext,
        group,
        keywords: ['painel', 'focar', 'proximo', 'pane'],
        run: () => {
          store.update((layout) => focusPane(layout, 'next', capacity))
          focusInto(get().focused)
        },
        when: several,
      },
      ...DIRECTIONS.map((direction) => ({
        id: `panes.focus.${direction}`,
        title: titles.focus[direction],
        group,
        keywords: ['painel', 'focar', 'pane'],
        run: () => {
          store.update((layout) => focusPane(layout, direction, capacity))
          focusInto(get().focused)
        },
        when: () => hasNeighbor(direction),
      })),
      ...DIRECTIONS.map((direction) => ({
        id: `panes.move.${direction}`,
        title: titles.move[direction],
        group,
        keywords: ['painel', 'mover', 'trocar', 'pane'],
        run: () => {
          store.update((layout) => movePane(layout, layout.focused, direction, capacity))
          focusInto(get().focused)
        },
        when: () => hasNeighbor(direction),
      })),
    ])
  }, [actions, maximized, panes])
}

/**
 * Ties the notes' tab groups to the panes: each pane has the group with its own id, a group left
 * by a pane that no longer exists joins the focused pane's, and opening a note goes to the pane
 * whose group has it.
 */
export function usePaneNotes(): void {
  const panes = usePanes()
  const { loaded } = useNotesHost()

  useEffect(() => {
    if (loaded === null) return
    const { workspace } = loaded.runtime
    const layout = panes.store.getSnapshot()
    workspace.retainGroups(
      layout.panes.map((pane) => pane.id),
      layout.focused,
    )
    panes.setNoteOwner({
      find: (path) => workspace.groupOf(path),
      bring: (path, pane) => {
        workspace.moveTab(path, pane)
      },
    })
    return () => {
      panes.setNoteOwner(null)
    }
  }, [loaded, panes])
}
