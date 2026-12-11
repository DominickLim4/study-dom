import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useModules } from '@/kernel'
import { useOpenVault } from '@/session'
import { navigationLayoutStore, saveNavigationLayout, useStore } from '@/session/personal'
import { isSettingsUnreadableError, type NavigationEntry } from '@/vault'
import { navigate } from '@/app/router'
import { strings } from '@/app/strings'
import { useAnnounce } from './Announcer'
import {
  areaLabel,
  defaultNavLayout,
  hideArea,
  navLayoutOf,
  showArea,
  type AreaActions,
  type AreaId,
  type NavLayout,
} from './nav-model'

// The navigation layout of the open vault (`navigation.items` in its settings, through
// '@/session/personal'), for everything that lists the areas: one store per vault, read once and
// followed when the file changes (this tab, another one, a sync). While it is read, or when it
// cannot be, the app's default layout stands.

/** How long the app waits for the layout before it shows the default one (see VaultGate). */
export const LAYOUT_WAIT_MS = 300

/**
 * The layout to show now: the vault's, or the default one while it is read or when it failed; made
 * again when a module comes or goes.
 */
export function useNavLayout(): NavLayout {
  const { fs } = useOpenVault()
  const state = useStore(navigationLayoutStore(fs))
  const modules = useModules()
  const entries = state.status === 'ready' ? state.value.entries : null
  return useMemo(
    () => (entries === null ? defaultNavLayout() : navLayoutOf(entries)),
    // The layout is made over the modules in use, which navLayoutOf reads from the registry.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- made again when the modules change
    [entries, modules],
  )
}

/**
 * Whether the layout was read (or failed, or took longer than LAYOUT_WAIT_MS): until then the app
 * keeps its opening screen, so the bar does not show the default order and then change.
 */
export function useNavLayoutSettled(): boolean {
  const { fs } = useOpenVault()
  const state = useStore(navigationLayoutStore(fs))
  const [late, setLate] = useState(false)
  const reading = state.status === 'loading'
  useEffect(() => {
    if (!reading) return
    const timer = setTimeout(() => {
      setLate(true)
    }, LAYOUT_WAIT_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [reading])
  return !reading || late
}

export interface NavLayoutEditor {
  layout: NavLayout
  /** The settings file is not JSON: nothing can be saved over it. */
  unreadable: boolean
  /** Shows and keeps every divider and area, in order. */
  arrange: (entries: readonly NavigationEntry[]) => void
}

/** The layout with the way to change it; a refused save is said in the status line. */
export function useNavLayoutEditor(): NavLayoutEditor {
  const { fs } = useOpenVault()
  const announce = useAnnounce()
  const state = useStore(navigationLayoutStore(fs))
  const layout = useNavLayout()
  const arrange = useCallback(
    (entries: readonly NavigationEntry[]) => {
      saveNavigationLayout(fs, entries).catch((error: unknown) => {
        announce(
          isSettingsUnreadableError(error) ? strings.nav.unreadable : strings.nav.failed,
          'negative',
        )
      })
    },
    [announce, fs],
  )
  return {
    layout,
    unreadable: state.status === 'ready' && state.value.unreadable,
    arrange,
  }
}

// "Organizar áreas…" opens Configurações › Aparência at "Áreas do app": one flag for the page, read
// by that section once it is on screen.
let focusAreas = false
const focusListeners = new Set<() => void>()

/** Goes to "Áreas do app" in Configurações, which then takes the keyboard. */
export function organizeAreas(): void {
  focusAreas = true
  for (const listener of [...focusListeners]) listener()
  navigate({ name: 'settings', section: 'aparencia' })
}

/** Whether "Áreas do app" was asked for; `done` clears the request once it is on screen. */
export function useAreasRequested(): { requested: boolean; done: () => void } {
  const requested = useSyncExternalStore(
    (listener) => {
      focusListeners.add(listener)
      return () => {
        focusListeners.delete(listener)
      }
    },
    () => focusAreas,
  )
  const done = useCallback(() => {
    focusAreas = false
    for (const listener of [...focusListeners]) listener()
  }, [])
  return { requested, done }
}

/** Hide an area (said in the status line, with Desfazer) or show it again; organize them all. */
export function useAreaActions(): AreaActions & { show: (name: AreaId) => void } {
  const { fs } = useOpenVault()
  const { layout, arrange } = useNavLayoutEditor()
  const announce = useAnnounce()
  return useMemo(() => {
    /** The layout as it is when Desfazer is pressed, with what changed since the hiding. */
    const current = () => {
      const state = navigationLayoutStore(fs).get()
      return state.status === 'ready' ? navLayoutOf(state.value.entries) : layout
    }
    const show = (name: AreaId) => {
      arrange(showArea(layout, name))
      announce(strings.nav.shownAgain(areaLabel(name)), 'positive')
    }
    return {
      hide: (name: AreaId) => {
        arrange(hideArea(layout, name))
        announce(strings.nav.hidden(areaLabel(name)), 'positive', {
          action: {
            label: strings.nav.undo,
            run: () => {
              arrange(showArea(current(), name))
            },
          },
        })
      },
      show,
      organize: organizeAreas,
    }
  }, [announce, arrange, fs, layout])
}
