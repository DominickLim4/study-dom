import { Folder, FolderOpen } from 'lucide-react'
import { createElement, type CSSProperties } from 'react'
import type { FolderAppearance } from '@/vault'
import { hueColor, useFolderIcon } from './folder-icons'

/**
 * A folder's icon in its chosen colour: its own icon when it chose one (the open or closed folder
 * otherwise), in one of the theme's hues. Decorative: the folder's name says what it is.
 */
export function FolderGlyph({
  appearance,
  open = false,
  className,
}: {
  appearance: FolderAppearance | undefined
  open?: boolean
  className: string
}) {
  const chosen = useFolderIcon(appearance?.icon)
  const color = appearance?.color ?? null
  const style: CSSProperties | undefined = color === null ? undefined : { color: hueColor(color) }
  if (chosen === 'pending') {
    return <span className={className} style={style} data-pending aria-hidden="true" />
  }
  // The icon is one of a fixed set of components (never made here), picked by its name.
  return createElement(chosen ?? (open ? FolderOpen : Folder), {
    className,
    style,
    'aria-hidden': true,
    focusable: false,
  })
}
