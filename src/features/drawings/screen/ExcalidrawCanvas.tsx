import { Excalidraw, MainMenu, hashElementsVersion } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from '@excalidraw/excalidraw/types'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DrawingScene } from '@/vault'
import { pointExcalidrawAtAppAssets } from './assets'

pointExcalidrawAtAppAssets()

// Excalidraw itself, loaded on demand (it is most of the weight of drawings). It reports every
// change of its scene; this component tells apart the changes the person made (drawing,
// typing, dropping) from Excalidraw's own reading of the file, and leaves out the changes that
// touch no element (selection, scroll, zoom, the tool in use), which never reach the buffer.

export interface ExcalidrawCanvasProps {
  scene: DrawingScene
  /** The file's view settings; only the canvas color is taken from them. */
  appState: Readonly<Record<string, unknown>> | null
  theme: 'light' | 'dark'
  /** A change of the elements or images; `byPerson` is false for Excalidraw's own adjustments. */
  onChange: (scene: DrawingScene, byPerson: boolean) => void
  /**
   * A key pressed inside the canvas that belongs to the app (its palette, its commands): run it
   * and return true, or return false to let Excalidraw have it.
   */
  onAppShortcut: (event: KeyboardEvent) => boolean
  /** Escape that Excalidraw has no use for: the keyboard goes back to the pane. */
  onEscape: () => void
  label: string
}

/** True while Escape would do something in Excalidraw (close, cancel, deselect, leave a tool). */
function escapeInUse(state: AppState): boolean {
  return (
    state.openMenu !== null ||
    state.openPopup !== null ||
    state.openDialog !== null ||
    state.openSidebar !== null ||
    state.contextMenu !== null ||
    state.editingTextElement !== null ||
    state.editingLinearElement !== null ||
    state.selectedLinearElement !== null ||
    state.newElement !== null ||
    state.multiElement !== null ||
    state.isCropping ||
    state.showHyperlinkPopup !== false ||
    state.activeTool.type !== 'selection' ||
    Object.keys(state.selectedElementIds).length > 0
  )
}

function asScene(elements: readonly OrderedExcalidrawElement[], files: BinaryFiles): DrawingScene {
  return { elements, files }
}

export default function ExcalidrawCanvas({
  scene,
  appState,
  theme,
  onChange,
  onAppShortcut,
  onEscape,
  label,
}: ExcalidrawCanvasProps) {
  const wrapper = useRef<HTMLDivElement>(null)
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  /** What the last reported change looked like: element versions and number of images. */
  const seen = useRef<string | null>(null)
  /** The person did something in the canvas since it loaded. */
  const touched = useRef(false)
  /** The person moved the view (or did anything else) since it loaded. */
  const viewTouched = useRef(false)
  const latest = useRef({ onChange, onAppShortcut, onEscape })
  useEffect(() => {
    latest.current = { onChange, onAppShortcut, onEscape }
  }, [onChange, onAppShortcut, onEscape])

  // Given once: Excalidraw reads its initial data on mount; a new scene from the file comes with
  // a new mount (the screen keys this component by the buffer's revision).
  const [initialData] = useState(() => initial(scene, appState))

  useEffect(() => {
    const element = wrapper.current
    if (element === null) return
    const touch = () => {
      touched.current = true
      viewTouched.current = true
    }
    const touchView = () => {
      viewTouched.current = true
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (latest.current.onAppShortcut(event)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        const state = api.current?.getAppState()
        if (state !== undefined && !escapeInUse(state)) {
          event.preventDefault()
          event.stopPropagation()
          latest.current.onEscape()
          return
        }
      }
      touch()
    }
    // Until the person moves the view, the drawing is fitted to the canvas whenever the canvas
    // changes size (the pane settling into its place, a divider dragged, a window resized).
    // Moving the view is not a change of the drawing: nothing is saved for it.
    let fitted: { width: number; height: number } | null = null
    const fit = new ResizeObserver(([entry]) => {
      if (entry === undefined || viewTouched.current) return
      const { width, height } = entry.contentRect
      if (width === 0 || height === 0) return
      if (fitted !== null && fitted.width === width && fitted.height === height) return
      fitted = { width, height }
      requestAnimationFrame(() => {
        if (viewTouched.current) return
        api.current?.scrollToContent(undefined, { fitToContent: true, animate: false })
      })
    })
    fit.observe(element)
    const options = { capture: true }
    element.addEventListener('keydown', onKey, options)
    element.addEventListener('wheel', touchView, { capture: true, passive: true })
    for (const type of ['pointerdown', 'paste', 'drop', 'cut'] as const) {
      element.addEventListener(type, touch, options)
    }
    return () => {
      fit.disconnect()
      element.removeEventListener('keydown', onKey, options)
      element.removeEventListener('wheel', touchView, { capture: true })
      for (const type of ['pointerdown', 'paste', 'drop', 'cut'] as const) {
        element.removeEventListener(type, touch, options)
      }
    }
  }, [])

  const uiOptions = useMemo(
    () => ({
      canvasActions: {
        changeViewBackgroundColor: false,
        clearCanvas: true,
        export: false as const,
        loadScene: false,
        saveToActiveFile: false,
        toggleTheme: false,
        saveAsImage: true,
      },
      tools: { image: true },
    }),
    [],
  )

  return (
    <div ref={wrapper} className="drawing-canvas" aria-label={label} role="group">
      <Excalidraw
        initialData={initialData}
        excalidrawAPI={(value) => {
          api.current = value
        }}
        theme={theme}
        langCode="pt-BR"
        UIOptions={uiOptions}
        aiEnabled={false}
        validateEmbeddable={false}
        handleKeyboardGlobally={false}
        onChange={(elements, _state, files) => {
          const key = `${String(hashElementsVersion(elements))}:${String(Object.keys(files).length)}`
          if (seen.current === key) return
          seen.current = key
          latest.current.onChange(asScene(elements, files), touched.current)
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
        </MainMenu>
      </Excalidraw>
    </div>
  )
}

function initial(
  scene: DrawingScene,
  appState: Readonly<Record<string, unknown>> | null,
): ExcalidrawInitialDataState {
  const background = appState?.['viewBackgroundColor']
  return {
    elements: scene.elements as unknown as NonNullable<ExcalidrawInitialDataState['elements']>,
    files: scene.files as unknown as BinaryFiles,
    appState: typeof background === 'string' ? { viewBackgroundColor: background } : {},
    scrollToContent: true,
  }
}
