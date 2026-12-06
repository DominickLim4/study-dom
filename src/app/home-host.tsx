import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { homeLayoutStore, saveHomeLayout, useStore, type HomeLayoutRead } from '@/session/personal'
import { useOpenVault } from '@/session'
import { isSettingsUnreadableError, type ArrangedBlock } from '@/vault'
import { registerCommands } from './commands/registry'
import { navigate } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Início's arrangement, composed here: the home feature shows the blocks and "Organizar Início";
// this host reads and keeps the arrangement in the vault's settings (`home.blocks`, through
// '@/session/personal'), and opens "Organizar Início" from the palette.

// "Organizar Início" is open: one flag for the page, so the palette can open it from anywhere.
let editing = false
const editingListeners = new Set<() => void>()

export function setHomeEditing(next: boolean): void {
  if (editing === next) return
  editing = next
  for (const listener of [...editingListeners]) listener()
}

export function useHomeEditing(): boolean {
  return useSyncExternalStore(
    (listener) => {
      editingListeners.add(listener)
      return () => {
        editingListeners.delete(listener)
      }
    },
    () => editing,
  )
}

/** The arrangement as kept (null while it is read) and the way to change it. */
export function useHomeLayout(): {
  layout: HomeLayoutRead | null
  arrange: (blocks: ArrangedBlock[]) => void
} {
  const { fs } = useOpenVault()
  const announce = useAnnounce()
  const state = useStore(homeLayoutStore(fs))
  const arrange = useCallback(
    (blocks: ArrangedBlock[]) => {
      const entries = blocks.map((block) =>
        block.hidden ? { id: block.id, hidden: true } : { id: block.id },
      )
      saveHomeLayout(fs, entries).catch((error: unknown) => {
        announce(
          isSettingsUnreadableError(error)
            ? strings.homeLayout.unreadable
            : strings.homeLayout.failed,
          'negative',
        )
      })
    },
    [announce, fs],
  )
  return {
    // A file that could not be read at all still shows Início, in the default order.
    layout:
      state.status === 'ready'
        ? state.value
        : state.status === 'error'
          ? { blocks: null, unreadable: false }
          : null,
    arrange,
  }
}

/** The palette's way to "Organizar Início": it opens on Início. */
export function useHomeCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'home.arrange',
          title: strings.commands.arrangeHome,
          group: strings.commands.groups.home,
          keywords: ['organizar', 'início', 'inicio', 'blocos', 'esconder', 'ordem', 'home'],
          run: () => {
            navigate({ name: 'home' })
            setHomeEditing(true)
          },
        },
      ]),
    [],
  )
}
