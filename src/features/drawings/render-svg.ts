import {
  exportToSvg as untypedExportToSvg,
  restoreElements as untypedRestore,
} from '@excalidraw/excalidraw'
import type { DrawingElement, DrawingFile, DrawingFileData } from '@/vault'
import { pointExcalidrawAtAppAssets } from './screen/assets'

// The part of previews that needs Excalidraw, loaded with it on first use.

pointExcalidrawAtAppAssets()

// The package's declarations of these two refer to modules it does not ship (@excalidraw/utils),
// so they are typed here by what this file uses.
const restoreElements = untypedRestore as unknown as (
  elements: readonly DrawingElement[],
  local: null,
) => DrawingElement[]
const exportToSvg = untypedExportToSvg as unknown as (options: {
  elements: readonly DrawingElement[]
  files: Readonly<Record<string, DrawingFileData>>
  appState: { exportBackground: boolean; exportWithDarkMode: boolean }
  exportPadding: number
}) => Promise<SVGSVGElement>

/** The drawing as an SVG on a transparent background, in the light colours of the file. */
export async function renderDrawingSvg(file: DrawingFile): Promise<SVGSVGElement> {
  const elements = restoreElements(file.scene.elements, null).filter(
    (element) => element.isDeleted !== true,
  )
  const svg = await exportToSvg({
    elements,
    files: file.scene.files,
    appState: { exportBackground: false, exportWithDarkMode: false },
    exportPadding: 8,
  })
  // Sized by its box in the note, keeping its proportions.
  const width = svg.getAttribute('width')
  const height = svg.getAttribute('height')
  if (width !== null && height !== null && !svg.hasAttribute('viewBox')) {
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  svg.setAttribute('aria-hidden', 'true')
  return svg
}
