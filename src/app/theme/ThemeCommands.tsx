import { useLayoutEffect } from 'react'
import { THEMES } from '@/ui/themes'
import { registerCommands } from '@/app/commands/registry'
import { strings } from '@/app/strings'
import { useThemeController } from './ThemeContext'

/**
 * The palette's commands to pick a theme by name, or go back to following the system. ("Alternar
 * tema", which swaps between the light and the dark of the pair, lives with the shell's commands.)
 */
export function ThemeCommands(): null {
  const theme = useThemeController()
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
        {
          id: 'theme.system',
          title: strings.commands.followSystemTheme,
          group: strings.commands.groups.appearance,
          keywords: ['tema', 'automático', 'claro', 'escuro'],
          run: () => theme.choose('system'),
        },
      ]),
    [theme],
  )
  return null
}
