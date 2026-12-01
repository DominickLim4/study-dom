import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { ResolvedTheme, ThemeController, ThemeSnapshot } from './theme'

const ThemeContext = createContext<ThemeController | null>(null)

export function ThemeProvider({
  controller,
  children,
}: {
  controller: ThemeController
  children: ReactNode
}) {
  return <ThemeContext value={controller}>{children}</ThemeContext>
}

export function useThemeController(): ThemeController {
  const controller = useContext(ThemeContext)
  if (controller === null) throw new Error('useTheme needs a ThemeProvider above it')
  return controller
}

export function useTheme(): ThemeSnapshot {
  const controller = useThemeController()
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
}

/** Writes the resolved theme on <html>, where the tokens read it. */
export function applyThemeToDocument(theme: ResolvedTheme): void {
  document.documentElement.dataset['theme'] = theme
}
