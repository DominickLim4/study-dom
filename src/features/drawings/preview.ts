import type { Stat, VaultFS, VaultPath } from '@/platform/types'
import {
  isDrawingFormatError,
  isDrawingPath,
  isEmptyScene,
  pathKey,
  readDrawing,
  type DrawingFile,
} from '@/vault'
import { drawingsStrings } from './strings'

// Previews of drawings embedded in notes (`![[x.excalidraw]]`). Drawn on demand with Excalidraw's
// export to SVG, which is loaded only when a note actually shows a drawing that has something
// drawn. Kept in memory by path and stat; never written anywhere. A preview follows its file:
// changed elsewhere or in another pane, it is drawn again.

const text = drawingsStrings.embed
/** Previews kept in memory at most (the oldest go first). */
const CACHE_LIMIT = 40

type Rendered =
  | { kind: 'svg'; svg: SVGSVGElement }
  | { kind: 'empty' }
  | { kind: 'missing' }
  | { kind: 'unreadable' }

export interface DrawingPreview {
  element: HTMLElement
  destroy(): void
}

export interface DrawingPreviews {
  /** A preview of the drawing at `path`, or null when `path` is not a drawing. */
  create(path: VaultPath, label: string): DrawingPreview | null
  dispose(): void
}

/** Draws a drawing file as SVG (loads Excalidraw). */
export type RenderSvg = (file: DrawingFile) => Promise<SVGSVGElement>

const renderWithExcalidraw: RenderSvg = async (file) => {
  const { renderDrawingSvg } = await import('./render-svg')
  return renderDrawingSvg(file)
}

function statKey(stat: Stat): string {
  return `${String(stat.size)}:${String(stat.mtime)}`
}

export function createDrawingPreviews(
  fs: VaultFS,
  render: RenderSvg = renderWithExcalidraw,
): DrawingPreviews {
  const cache = new Map<string, { stat: string; rendered: Promise<Rendered> }>()
  const mounted = new Set<{ path: VaultPath; refresh: () => void }>()

  const draw = async (path: VaultPath): Promise<Rendered> => {
    let file: DrawingFile
    try {
      file = await readDrawing(fs, path)
    } catch (error) {
      if (isDrawingFormatError(error)) return { kind: 'unreadable' }
      return { kind: 'missing' }
    }
    if (isEmptyScene(file.scene)) return { kind: 'empty' }
    return { kind: 'svg', svg: await render(file) }
  }

  const preview = async (path: VaultPath): Promise<Rendered> => {
    let stat: Stat | null
    try {
      stat = await fs.stat(path)
    } catch {
      stat = null
    }
    if (stat === null) return { kind: 'missing' }
    const key = pathKey(path)
    const known = statKey(stat)
    const cached = cache.get(key)
    if (cached?.stat === known) return cached.rendered
    const rendered = draw(path).catch((): Rendered => ({ kind: 'unreadable' }))
    cache.delete(key)
    cache.set(key, { stat: known, rendered })
    while (cache.size > CACHE_LIMIT) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
    return rendered
  }

  const stopWatching = fs.watch((paths) => {
    for (const entry of mounted) {
      const key = pathKey(entry.path)
      if (
        paths.some(
          (changed) =>
            changed === '' || key === pathKey(changed) || key.startsWith(`${pathKey(changed)}/`),
        )
      ) {
        entry.refresh()
      }
    }
  })

  return {
    create(path, label) {
      if (!isDrawingPath(path)) return null
      const element = document.createElement('span')
      element.className = 'drawing-embed'
      element.setAttribute('role', 'img')
      element.setAttribute('aria-label', text.label(label))
      element.title = text.open
      let generation = 0
      let destroyed = false
      const show = (state: Rendered['kind'] | 'loading', content: Node | string) => {
        element.dataset['state'] = state
        element.replaceChildren(content)
      }
      const refresh = () => {
        const mine = ++generation
        if (element.dataset['state'] === undefined) show('loading', text.loading)
        void preview(path).then((rendered) => {
          if (destroyed || mine !== generation) return
          switch (rendered.kind) {
            case 'svg':
              show('svg', rendered.svg.cloneNode(true))
              break
            case 'empty':
              show('empty', text.empty)
              break
            case 'missing':
              show('missing', text.missing)
              break
            case 'unreadable':
              show('unreadable', text.unreadable)
              break
          }
        })
      }
      const entry = { path, refresh }
      mounted.add(entry)
      refresh()
      return {
        element,
        destroy() {
          destroyed = true
          mounted.delete(entry)
        },
      }
    },
    dispose() {
      stopWatching()
      mounted.clear()
      cache.clear()
    },
  }
}
