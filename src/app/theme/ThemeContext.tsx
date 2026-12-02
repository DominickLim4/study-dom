import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { themeInfo, type ThemeId } from '@/ui/themes'
import type { ThemeController, ThemeSnapshot } from './theme'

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

/**
 * Writes the theme on <html>, where the tokens read it, with its scheme beside it for what only
 * knows light and dark; and gives the browser's own chrome (the PWA title bar, a phone's status
 * bar) the frame's colour.
 */
export function applyThemeToDocument(theme: ThemeId): void {
  const root = document.documentElement
  root.dataset['theme'] = theme
  root.dataset['scheme'] = themeInfo(theme).scheme
  const metas = document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
  let meta = metas[0]
  if (meta === undefined) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  // The page ships one colour per system scheme for the paint before this runs; from here on
  // there is one, the active theme's.
  for (const extra of [...metas].slice(1)) extra.remove()
  meta.removeAttribute('media')
  meta.content = themeInfo(theme).frame
}
