import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

// Annotations drawn over a note being read (the highlighter of a lesson): runs of colour over the
// text and a small handle after each annotation, plus what the person selects. Offsets count in
// the note's text as read (see textMap), never in the editor's positions, so whoever keeps the
// annotations (the courses) can find them again in a changed text without knowing the editor.
// Nothing here changes the document.

/** A stretch of text drawn in one annotation's colour; `keys` are every annotation under it. */
export interface ReaderRun {
  start: number
  end: number
  key: string
  keys: readonly string[]
  color: string
}

/** The handle of an annotation: a button after its last character (the keyboard's way in). */
export interface ReaderHandle {
  key: string
  /** The offset it follows: the annotation's end. */
  at: number
  color: string
  /** Its accessible name ("Marca amarela com comentário"). */
  label: string
  /** Shown with a visible sign (an annotation with a comment); otherwise only when focused. */
  comment: boolean
}

/** Text the person selected in the note: offsets in the text as read, and where it is drawn. */
export interface ReaderSelection {
  start: number
  end: number
  /** Made with the keyboard (caret browsing, a screen reader) rather than the pointer. */
  keyboard: boolean
  /** Where the selection is on the screen now; null when it is gone. */
  rect: () => DOMRect | null
}

export interface ReaderAnnotationEvent {
  /** 'peek': pointer over it or keyboard on its handle; 'leave': gone; 'activate': clicked, tapped, Enter. */
  kind: 'peek' | 'leave' | 'activate'
  key: string
  /** The element to place what shows next to (a run of the annotation, or its handle). */
  element: HTMLElement
  via: 'mouse' | 'touch' | 'keyboard'
}

/** What a reader draws over its text and tells about it. */
export interface ReaderAnnotations {
  runs: readonly ReaderRun[]
  handles: readonly ReaderHandle[]
  /** The note's text as read (what offsets count in), each time the note is drawn anew. */
  onText: (text: string) => void
  onSelection: (selection: ReaderSelection | null) => void
  onAnnotation: (event: ReaderAnnotationEvent) => void
}

// ---- the text as read ---------------------------------------------------------------------------

/** A piece of text of the document: where it is in the editor and in the text as read. */
interface Segment {
  pos: number
  offset: number
  length: number
}

export interface TextMap {
  /** The text of the document: its text blocks one after the other, each on its own line. */
  text: string
  segments: readonly Segment[]
}

/**
 * The text of a document as read, block by block (a line break between text blocks and for a hard
 * break), without the blocks `skip` leaves out (an activity's source, which is drawn as a
 * component and never read as text).
 */
export function textMap(doc: ProseMirrorNode, skip: (node: ProseMirrorNode) => boolean): TextMap {
  let text = ''
  const segments: Segment[] = []
  const breakLine = () => {
    if (text.length > 0 && !text.endsWith('\n')) text += '\n'
  }
  doc.descendants((node, pos) => {
    if (skip(node)) {
      breakLine()
      return false
    }
    if (node.isText) {
      const value = node.text ?? ''
      segments.push({ pos, offset: text.length, length: value.length })
      text += value
      return false
    }
    if (node.type.name === 'hardBreak') {
      text += '\n'
      return false
    }
    if (node.isTextblock) breakLine()
    return true
  })
  return { text, segments }
}

/**
 * The editor position of an offset of the text: a start goes forward to the next piece of text
 * when it falls between pieces, an end goes back to the one before. Null outside the text.
 */
export function positionOf(map: TextMap, offset: number, edge: 'start' | 'end'): number | null {
  const { segments } = map
  if (edge === 'start') {
    for (const segment of segments) {
      if (offset < segment.offset + segment.length) {
        return segment.pos + Math.max(0, offset - segment.offset)
      }
    }
    return null
  }
  for (let index = segments.length - 1; index >= 0; index--) {
    const segment = segments[index]
    if (segment === undefined) continue
    if (offset > segment.offset) {
      return segment.pos + Math.min(segment.length, offset - segment.offset)
    }
  }
  return null
}

/** The offset of an editor position: between pieces of text, the next one's start or the last one's end. */
export function offsetOf(map: TextMap, pos: number, edge: 'start' | 'end'): number {
  const { segments } = map
  let before = 0
  for (const segment of segments) {
    if (pos < segment.pos) return edge === 'start' ? segment.offset : before
    if (pos <= segment.pos + segment.length) return segment.offset + (pos - segment.pos)
    before = segment.offset + segment.length
  }
  return before
}

/** The editor ranges that draw the text [start, end): one per piece of text it crosses. */
export function rangesOf(map: TextMap, start: number, end: number): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = []
  for (const segment of map.segments) {
    const from = Math.max(start, segment.offset)
    const to = Math.min(end, segment.offset + segment.length)
    if (from >= to) continue
    ranges.push({
      from: segment.pos + from - segment.offset,
      to: segment.pos + to - segment.offset,
    })
  }
  return ranges
}

// ---- drawing -----------------------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg'

/** Lucide's message-square, drawn without React (the handle is a plain node of the editor). */
function commentIcon(): SVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute(
    'd',
    'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
  )
  svg.append(path)
  return svg
}

/** The latest annotations and callbacks, read by the plugin's events (one per reader). */
interface AnnotationBridge {
  current: ReaderAnnotations | null
}

interface PluginState {
  map: TextMap
  decorations: DecorationSet
}

const pluginKey = new PluginKey<PluginState>('readerAnnotations')

let lastPointer: 'mouse' | 'touch' | 'pen' = 'mouse'

function via(): 'mouse' | 'touch' {
  return lastPointer === 'touch' ? 'touch' : 'mouse'
}

function handleElement(handle: ReaderHandle, bridge: AnnotationBridge): HTMLElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'rm-handle'
  button.dataset['markHandle'] = handle.key
  button.dataset['color'] = handle.color
  if (handle.comment) {
    button.dataset['comment'] = ''
    button.append(commentIcon())
  }
  button.setAttribute('aria-label', handle.label)
  const send = (kind: ReaderAnnotationEvent['kind'], how: ReaderAnnotationEvent['via']) => {
    bridge.current?.onAnnotation({ kind, key: handle.key, element: button, via: how })
  }
  let pressed = false
  button.addEventListener('pointerdown', (event) => {
    lastPointer = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse'
    pressed = true
  })
  button.addEventListener('focus', () => {
    // Focus from a press is the click's; any other is the keyboard's, a peek at the comment.
    if (!pressed) send('peek', 'keyboard')
    pressed = false
  })
  button.addEventListener('blur', () => {
    send('leave', 'keyboard')
  })
  button.addEventListener('mouseenter', () => {
    send('peek', 'mouse')
  })
  button.addEventListener('mouseleave', () => {
    send('leave', 'mouse')
  })
  button.addEventListener('click', (event) => {
    event.preventDefault()
    // A click by Enter or Space comes with no pointer (detail 0).
    send('activate', event.detail === 0 ? 'keyboard' : via())
  })
  return button
}

function decorate(
  doc: ProseMirrorNode,
  map: TextMap,
  annotations: ReaderAnnotations | null,
  bridge: AnnotationBridge,
): DecorationSet {
  if (annotations === null) return DecorationSet.empty
  const decorations: Decoration[] = []
  for (const run of annotations.runs) {
    for (const { from, to } of rangesOf(map, run.start, run.end)) {
      decorations.push(
        Decoration.inline(from, to, {
          nodeName: 'mark',
          class: 'rm-mark',
          'data-color': run.color,
          'data-mark': run.key,
          'data-marks': run.keys.join(' '),
        }),
      )
    }
  }
  for (const handle of annotations.handles) {
    const pos = positionOf(map, handle.at, 'end')
    if (pos === null) continue
    decorations.push(
      Decoration.widget(pos, () => handleElement(handle, bridge), {
        side: -1,
        key: `${handle.key}|${handle.color}|${handle.label}|${String(handle.comment)}`,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
    )
  }
  return DecorationSet.create(doc, decorations)
}

/** The mark element of an annotation under an event's target, if any. */
function markUnder(target: EventTarget | null): HTMLElement | null {
  const element = target instanceof Element ? target : null
  return element?.closest<HTMLElement>('mark.rm-mark[data-mark]') ?? null
}

/** Watches the page's selection and tells the reader's when it settles (after the pointer lets go). */
class SelectionWatch {
  private down = false
  private keyed = false
  private shown = false
  private frame = 0

  constructor(
    private readonly view: EditorView,
    private readonly bridge: AnnotationBridge,
  ) {
    document.addEventListener('selectionchange', this.onChange)
    document.addEventListener('pointerup', this.onUp, true)
    document.addEventListener('keydown', this.onKey, true)
    view.dom.addEventListener('pointerdown', this.onDown)
  }

  destroy() {
    cancelAnimationFrame(this.frame)
    document.removeEventListener('selectionchange', this.onChange)
    document.removeEventListener('pointerup', this.onUp, true)
    document.removeEventListener('keydown', this.onKey, true)
    this.view.dom.removeEventListener('pointerdown', this.onDown)
  }

  private readonly onDown = (event: PointerEvent) => {
    lastPointer = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse'
    this.down = true
    this.keyed = false
  }

  private readonly onUp = () => {
    if (!this.down) return
    this.down = false
    this.schedule()
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Shift') this.keyed = true
  }

  private readonly onChange = () => {
    if (!this.down) this.schedule()
  }

  private schedule() {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      this.report()
    })
  }

  private report() {
    const selection = this.read()
    if (selection === null && !this.shown) return
    this.shown = selection !== null
    this.bridge.current?.onSelection(selection)
  }

  private read(): ReaderSelection | null {
    const { view } = this
    const state = pluginKey.getState(view.state)
    const selection = document.getSelection()
    if (state === undefined || selection === null || selection.rangeCount === 0) return null
    if (selection.isCollapsed) return null
    const range = selection.getRangeAt(0)
    const root = view.dom
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
    let from: number
    let to: number
    try {
      from = view.posAtDOM(range.startContainer, range.startOffset, -1)
      to = view.posAtDOM(range.endContainer, range.endOffset, 1)
    } catch {
      return null
    }
    const start = offsetOf(state.map, Math.min(from, to), 'start')
    const end = offsetOf(state.map, Math.max(from, to), 'end')
    if (start >= end) return null
    const live = range.cloneRange()
    return {
      start,
      end,
      keyboard: this.keyed,
      rect: () => {
        const box = live.getBoundingClientRect()
        return box.width === 0 && box.height === 0 ? null : box
      },
    }
  }
}

/** The annotations' extension of one reader, and how to hand it the latest annotations. */
export interface AnnotationLayer {
  extension: Extension
  /** The annotations to draw and tell from now on (redraw with refreshAnnotations). */
  update: (annotations: ReaderAnnotations | null) => void
}

/**
 * The reader's annotations, as an editor extension. `skip` leaves blocks out of the text as read
 * (see textMap).
 */
export function annotationLayer(skip: (node: ProseMirrorNode) => boolean): AnnotationLayer {
  const bridge: AnnotationBridge = { current: null }
  return {
    extension: readerAnnotations(bridge, skip),
    update: (annotations) => {
      bridge.current = annotations
    },
  }
}

function readerAnnotations(
  bridge: AnnotationBridge,
  skip: (node: ProseMirrorNode) => boolean,
): Extension {
  return Extension.create({
    name: 'readerAnnotations',
    addProseMirrorPlugins() {
      return [
        new Plugin<PluginState>({
          key: pluginKey,
          state: {
            init: (_config, state: EditorState) => {
              const map = textMap(state.doc, skip)
              return { map, decorations: decorate(state.doc, map, bridge.current, bridge) }
            },
            apply: (tr, previous, _old, state) => {
              const changed = tr.docChanged
              const map = changed ? textMap(state.doc, skip) : previous.map
              if (!changed && tr.getMeta(pluginKey) !== true) return previous
              return { map, decorations: decorate(state.doc, map, bridge.current, bridge) }
            },
          },
          props: {
            decorations: (state) => pluginKey.getState(state)?.decorations ?? null,
            handleDOMEvents: {
              pointerdown: (_view, event) => {
                lastPointer =
                  event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse'
                return false
              },
              mouseover: (_view, event) => {
                const mark = markUnder(event.target)
                const from = markUnder(event.relatedTarget)
                const key = mark?.dataset['mark']
                if (mark === null || key === undefined || from?.dataset['mark'] === key) {
                  return false
                }
                bridge.current?.onAnnotation({ kind: 'peek', key, element: mark, via: 'mouse' })
                return false
              },
              mouseout: (_view, event) => {
                const mark = markUnder(event.target)
                const to = markUnder(event.relatedTarget)
                const key = mark?.dataset['mark']
                if (mark === null || key === undefined || to?.dataset['mark'] === key) return false
                bridge.current?.onAnnotation({ kind: 'leave', key, element: mark, via: 'mouse' })
                return false
              },
              click: (_view, event) => {
                const mark = markUnder(event.target)
                const key = mark?.dataset['mark']
                if (mark === null || key === undefined) return false
                // A click that ends a selection is the selection's, not the mark's.
                const selection = document.getSelection()
                if (selection !== null && !selection.isCollapsed) return false
                bridge.current?.onAnnotation({ kind: 'activate', key, element: mark, via: via() })
                return false
              },
            },
          },
          view: (view) => {
            const watch = new SelectionWatch(view, bridge)
            return {
              destroy: () => {
                watch.destroy()
              },
            }
          },
        }),
      ]
    },
  })
}

/** The text as read of a reader's document (what annotations count their offsets in). */
export function annotatedText(view: EditorView): string {
  return pluginKey.getState(view.state)?.map.text ?? ''
}

/** Draws the reader's annotations again from `bridge.current` (after they changed). */
export function refreshAnnotations(view: EditorView): void {
  view.dispatch(view.state.tr.setMeta(pluginKey, true))
}

/** The handle of the annotation `key` in a reader, to move the keyboard to it. */
export function annotationHandle(root: ParentNode, key: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-mark-handle="${CSS.escape(key)}"]`)
}
