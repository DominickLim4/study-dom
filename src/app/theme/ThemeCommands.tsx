import { useEffect, useLayoutEffect } from 'react'
import { useOpenVault } from '@/session'
import { customThemesStore, useStore } from '@/session/personal'
import { THEMES } from '@/ui/themes'
import { registerCommands } from '@/app/commands/registry'
import { strings } from '@/app/strings'
import { entryOf, loadPalette } from './custom-entries'
import { useTheme, useThemeController } from './ThemeContext'

/**
 * The palette's commands to pick a theme by name (built-in or created), or go back to following
 * the system. ("Alternar tema", which swaps between the light and the dark of the pair, lives with
 * the shell's commands.)
 */
export function ThemeCommands(): null {
  const theme = useThemeController()
  const { custom } = useTheme()
  useLayoutEffect(
    () =>
      registerCommands([
        ...THEMES.map((info) => ({
          id: `theme.use.${info.id}`,
          title: strings.commands.useTheme(info.name),
          group: strings.commands.groups.appearance,
          keywords: ['tema', 'cores', info.scheme === 'dark' ? 'escuro' : 'claro'],
          run: () => theme.choose(info.id),
        })),
        ...custom.map((entry) => ({
          id: `theme.use.${entry.key}`,
          title: strings.commands.useTheme(entry.name),
          group: strings.commands.groups.appearance,
          keywords: ['tema', 'cores', 'meu', entry.scheme === 'dark' ? 'escuro' : 'claro'],
          run: () => theme.choose(entry.key),
        })),
        {
          id: 'theme.system',
          title: strings.commands.followSystemTheme,
          group: strings.commands.groups.appearance,
          keywords: ['tema', 'automático', 'claro', 'escuro'],
          run: () => theme.choose('system'),
        },
      ]),
    [custom, theme],
  )
  return null
}

/**
 * Inside an open vault: hands the theme controller the vault's created themes each time they are
 * read (on opening, and whenever the settings file changes, here or on another device). Only a
 * list read whole is final: then a created theme of this device's setting that is not in it falls
 * back to the light theme. An unreadable file changes nothing. An absent file (perhaps only for a
 * moment, as a sync deletes and writes it again) shows the light theme without changing the
 * device's setting.
 */
export function CustomThemesSync(): null {
  const state = useStore(customThemesStore(useOpenVault().fs))
  const controller = useThemeController()
  useEffect(() => {
    if (state.status !== 'ready' || state.value.unreadable) return
    const { themes, absent } = state.value
    if (themes.length === 0) {
      controller.setCustomThemes([], true, absent ? 'session' : 'remember')
      return
    }
    let current = true
    loadPalette().then(
      (palette) => {
        if (!current) return
        controller.setCustomThemes(
          themes.flatMap((theme) => entryOf(palette, theme) ?? []),
          true,
        )
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [controller, state])
  return null
}
