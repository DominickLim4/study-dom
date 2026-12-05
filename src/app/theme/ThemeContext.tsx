import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { setThemeFaces } from './document-faces'
import type { ThemeController, ThemeKey, ThemeLook, ThemeSnapshot } from './theme'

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
 * knows light and dark; puts a created theme's faces on it; and gives the browser's own chrome
 * (the PWA title bar, a phone's status bar) the frame's colour.
 */
export function applyThemeToDocument(theme: ThemeKey, look: ThemeLook): void {
  const root = document.documentElement
  root.dataset['theme'] = theme
  root.dataset['scheme'] = look.scheme
  setThemeFaces(look.fonts)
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
  meta.content = look.frame
}

const STYLE_ID = 'study-custom-themes'

/**
 * The stylesheets of the created themes, in one <style> at the end of <head>: after the app's own
 * CSS, so a created theme's tokens hold on <html> as the built-in ones do. Text only, never markup.
 */
export function installCustomThemeStyles(css: string): void {
  let style = document.getElementById(STYLE_ID)
  if (style === null) {
    if (css === '') return
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.append(style)
  }
  style.textContent = css
}
