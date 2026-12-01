import { useSyncExternalStore } from 'react'
import { SETTINGS_SECTIONS, type SettingsSection } from '@/features/settings/sections'
import type { VaultPath } from '@/platform/types'
import { normalizePath } from '@/vault'

// Hash routes: the same static build works under any subpath (GitHub Pages) and in a desktop shell.
// A few destinations do not need a routing library; this file is the only place that knows the URLs.

export type Route =
  | { name: 'home' }
  | { name: 'settings'; section: SettingsSection }
  /** The notes area: `resume` shows the note last open, if any; otherwise the recent notes. */
  | { name: 'notes'; resume: boolean }
  | { name: 'note'; path: VaultPath }

const SETTINGS_PATH = '/configuracoes'
const NOTES_PATH = '/notes'
const RECENT_QUERY = '?recentes'

function isSection(value: string): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value)
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

/** A note's path from its encoded segments; null unless it is a valid vault path to a note. */
function notePath(encoded: string): VaultPath | null {
  const segments = encoded.split('/').map(decode)
  if (segments.some((segment) => segment === null)) return null
  try {
    const path = normalizePath(segments.join('/'))
    return /\.md$/i.test(path) ? path : null
  } catch {
    return null
  }
}

/** Unknown paths fall back to Início; '/configuracoes' alone opens its first section. */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  if (raw === NOTES_PATH + RECENT_QUERY) return { name: 'notes', resume: false }
  if (raw === NOTES_PATH || raw === `${NOTES_PATH}/`) return { name: 'notes', resume: true }
  if (raw.startsWith(`${NOTES_PATH}/`)) {
    const path = notePath(raw.slice(NOTES_PATH.length + 1))
    return path === null ? { name: 'notes', resume: true } : { name: 'note', path }
  }
  const path = (decode(raw) ?? '').replace(/\/+$/, '')
  if (path === SETTINGS_PATH) return { name: 'settings', section: 'aparencia' }
  if (path.startsWith(`${SETTINGS_PATH}/`)) {
    const section = path.slice(SETTINGS_PATH.length + 1)
    if (isSection(section)) return { name: 'settings', section }
  }
  return { name: 'home' }
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/'
    case 'settings':
      return `#${SETTINGS_PATH}/${route.section}`
    case 'notes':
      return route.resume ? `#${NOTES_PATH}` : `#${NOTES_PATH}${RECENT_QUERY}`
    case 'note':
      return `#${NOTES_PATH}/${route.path.split('/').map(encodeURIComponent).join('/')}`
  }
}

/** Goes to `route`; with `replace`, the current history entry is replaced instead of added to. */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const href = routeHref(route)
  if (location.hash === href) return
  if (options.replace === true) {
    history.replaceState(history.state, '', href)
    // replaceState does not announce the change; the route listeners still need to hear of it.
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    location.hash = href
  }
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
