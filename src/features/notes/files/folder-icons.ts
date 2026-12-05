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
import type { Hue } from '@/vault'

// The icons folders are drawn with. A few common ones come with the first page; the rest of the
// catalog (a few hundred, with their Portuguese search words) is its own chunk, loaded when the
// tree shows an icon outside these or the picker opens. Until it arrives such a folder keeps an
// empty space of the icon's size, so nothing moves and no wrong icon flashes.

export const COMMON_FOLDER_ICONS: Readonly<Record<string, LucideIcon>> = {
  'book-open': BookOpen,
  briefcase: Briefcase,
  code: Code,
  'flask-conical': FlaskConical,
  'graduation-cap': GraduationCap,
  heart: Heart,
  lightbulb: Lightbulb,
  palette: Palette,
  star: Star,
}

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
 * The icon drawn for a folder that chose `name`: the component; 'pending' while the catalog loads;
 * null for no choice or a name this version does not know (the default folder icon then).
 */
export function useFolderIcon(name: string | null | undefined): LucideIcon | 'pending' | null {
  const known = name === null || name === undefined ? null : COMMON_FOLDER_ICONS[name]
  const map = useSyncExternalStore(subscribe, () => icons)
  const broken = useSyncExternalStore(subscribe, () => failed)
  const needs = name !== null && name !== undefined && known === undefined && map === null
  useEffect(() => {
    if (needs) loadIconCatalog().catch(() => undefined)
  }, [needs])
  if (name === null || name === undefined) return null
  if (known !== undefined) return known
  if (map === null) return broken ? null : 'pending'
  return map.get(name) ?? null
}

/** The CSS colour of a hue of the theme (its token). */
export function hueColor(hue: Hue): string {
  return `var(--${hue})`
}
