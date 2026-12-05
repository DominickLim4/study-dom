import type { LucideIcon } from 'lucide-react'
import {
  BookOpen,
  Briefcase,
  Code,
  FlaskConical,
  GraduationCap,
  Heart,
  Lightbulb,
  Palette,
  Star,
} from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'
import { isFolderIconName, type Hue } from '@/vault'

// The icons folders are drawn with. A few common ones come with the first page; the rest of the
// catalog (a few hundred, with their Portuguese search words) is its own chunk, loaded when the
// tree shows an icon outside these or the picker opens. Until it arrives such a folder keeps an
// empty space of the icon's size, so nothing moves and no wrong icon flashes.

// A Map, never a plain object: names come from synced files, and 'constructor' must not find
// Object's own property.
export const COMMON_FOLDER_ICONS: ReadonlyMap<string, LucideIcon> = new Map([
  ['book-open', BookOpen],
  ['briefcase', Briefcase],
  ['code', Code],
  ['flask-conical', FlaskConical],
  ['graduation-cap', GraduationCap],
  ['heart', Heart],
  ['lightbulb', Lightbulb],
  ['palette', Palette],
  ['star', Star],
])

type Catalog = typeof import('./icon-catalog')

let catalog: Catalog | null = null
let icons: ReadonlyMap<string, LucideIcon> | null = null
let loading: Promise<Catalog> | null = null
/** The last load failed (offline before it was cached): folders show the default icon. */
let failed = false
const listeners = new Set<() => void>()

/** Loads the icon catalog once; every later call gives the same promise. */
export function loadIconCatalog(): Promise<Catalog> {
  loading ??= import('./icon-catalog').then(
    (loaded) => {
      catalog = loaded
      icons = new Map(loaded.ICON_CATALOG.map((entry) => [entry.name, entry.icon]))
      for (const listener of [...listeners]) listener()
      return loaded
    },
    (error: unknown) => {
      loading = null
      failed = true
      for (const listener of [...listeners]) listener()
      throw error
    },
  )
  return loading
}

/** The catalog if it has loaded already. */
export function loadedIconCatalog(): Catalog | null {
  return catalog
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * The icon drawn for a folder that chose `name`, given the catalog's icons (null until loaded) and
 * whether loading failed: the component; 'pending' while the catalog loads; null for no choice or a
 * name this version does not draw (the plain folder icon then).
 */
export function resolveFolderIcon(
  name: string | null | undefined,
  catalogIcons: ReadonlyMap<string, LucideIcon> | null,
  catalogFailed: boolean,
): LucideIcon | 'pending' | null {
  if (name === null || name === undefined || !isFolderIconName(name)) return null
  const known = COMMON_FOLDER_ICONS.get(name)
  if (known !== undefined) return known
  if (catalogIcons === null) return catalogFailed ? null : 'pending'
  return catalogIcons.get(name) ?? null
}

/** {@link resolveFolderIcon} as a hook: loads the catalog when the name needs it. */
export function useFolderIcon(name: string | null | undefined): LucideIcon | 'pending' | null {
  const map = useSyncExternalStore(subscribe, () => icons)
  const broken = useSyncExternalStore(subscribe, () => failed)
  const resolved = resolveFolderIcon(name, map, broken)
  const needs = resolved === 'pending'
  useEffect(() => {
    if (needs) loadIconCatalog().catch(() => undefined)
  }, [needs])
  return resolved
}

/** The CSS colour of a hue of the theme (its token). */
export function hueColor(hue: Hue): string {
  return `var(--${hue})`
}
