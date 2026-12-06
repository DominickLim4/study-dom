import { useMemo } from 'react'
import {
  addCustomTheme,
  removeCustomTheme,
  renameCustomTheme,
  updateCustomTheme,
  type CustomTheme,
  type CustomThemeInput,
  type CustomThemePatch,
} from '@/vault'
import { customThemesStore, useStore } from './personal'
import type { Measured } from './react'
import { useOpenVault } from './react'

// The actions on the created themes, apart from reading them ('./personal'): only the creator,
// loaded on demand, writes them, so the first load carries the reading alone.

export interface CustomThemesState {
  state: Measured<{ themes: CustomTheme[]; unreadable: boolean; absent: boolean }>
  /** Each action writes and shows the list as written; CustomThemeError when refused. */
  add: (input: CustomThemeInput) => Promise<CustomTheme>
  update: (id: string, patch: CustomThemePatch) => Promise<CustomTheme[]>
  rename: (id: string, name: string) => Promise<CustomTheme[]>
  remove: (id: string) => Promise<CustomTheme[]>
}

/** The themes created in the vault (they follow it to every device), with the actions on them. */
export function useCustomThemes(): CustomThemesState {
  const { fs } = useOpenVault()
  const store = customThemesStore(fs)
  const state = useStore(store)
  return useMemo(() => {
    const shown = async (written: Promise<CustomTheme[]>) => {
      const themes = await written
      store.show({ themes, unreadable: false, absent: false })
      return themes
    }
    return {
      state,
      add: async (input) => {
        const added = await addCustomTheme(fs, input)
        store.show({ themes: added.themes, unreadable: false, absent: false })
        return added.theme
      },
      update: (id, patch) => shown(updateCustomTheme(fs, id, patch)),
      rename: (id, name) => shown(renameCustomTheme(fs, id, name)),
      remove: (id) => shown(removeCustomTheme(fs, id)),
    }
  }, [fs, store, state])
}
