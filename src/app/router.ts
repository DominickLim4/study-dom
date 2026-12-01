import { useSyncExternalStore } from 'react'
import { SETTINGS_SECTIONS, type SettingsSection } from '@/features/settings/sections'

// Hash routes: the same static build works under any subpath (GitHub Pages) and in a desktop shell.
// Two destinations do not need a routing library; this file is the only place that knows the URLs.

export type Route = { name: 'home' } | { name: 'settings'; section: SettingsSection }

const SETTINGS_PATH = '/configuracoes'

function isSection(value: string): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value)
}

/** Unknown paths fall back to Início; '/configuracoes' alone opens its first section. */
export function parseHash(hash: string): Route {
  const path = decodeURIComponent(hash.replace(/^#/, '')).replace(/\/+$/, '')
  if (path === SETTINGS_PATH) return { name: 'settings', section: 'aparencia' }
  if (path.startsWith(`${SETTINGS_PATH}/`)) {
    const section = path.slice(SETTINGS_PATH.length + 1)
    if (isSection(section)) return { name: 'settings', section }
  }
  return { name: 'home' }
}

export function routeHref(route: Route): string {
  return route.name === 'home' ? '#/' : `#${SETTINGS_PATH}/${route.section}`
}

export function navigate(route: Route): void {
  const href = routeHref(route)
  if (location.hash !== href) location.hash = href
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener)
  return () => {
    window.removeEventListener('hashchange', listener)
  }
}

const getHash = () => location.hash

/** The current route, from the location hash. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, () => '')
  return parseHash(hash)
}
