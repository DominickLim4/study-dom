import { CornerDownRight, Maximize, Minus, Plus, SquarePlus, Trash2 } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  IconButton,
} from '@/ui'
import { reducedMotion, useEntrance } from '@/ui/motion'
import {
  LAYOUT,
  layoutRoadmap,
  nodeSize,
  roadmapEdges,
  type LayoutBox,
  type LayoutSize,
  type Roadmap,
  type RoadmapEdgeStyle,
  type RoadmapNode,
  type RoadmapNodeStatus,
} from '@/vault'
import { moveNodes, placeNew, snap, type NewPlace } from './roadmap-edit'
import {
  boxAt,
  boxesIn,
  curveBetween,
  fitView,
  rectBetween,
  revealView,
  startView,
  toCanvas,
  zoomAt,
  ZOOM,
  type Rect,
  type View,
} from './roadmap-geometry'
import { isNavKey, moveFrom, nodeLabel, readingOrder, treePlaces } from './roadmap-nav'
import { roadmapStrings as text } from './roadmap-strings'
import {
  classifyWheel,
  GLIDE_MS,
  glideView,
  rememberWheel,
  sameView,
  wheelView,
  type WheelMemory,
} from './roadmap-wheel'

// The roadmap drawn on an endless canvas: blocks laid out by layoutRoadmap (with their measured
// sizes), the tree's lines and the extra ones, pan by dragging the empty canvas or scrolling a
// trackpad, zoom with the mouse wheel, Ctrl and the wheel, a pinch, or the buttons (see
// roadmap-wheel). The blocks are a tree for the keyboard and the screen reader (arrows move, Enter
// opens). A right click (or Shift+F10 on a block) shows a menu: a block's actions on a block, "Novo
// bloco aqui" on the empty canvas when the roadmap can be edited. In edit mode blocks drag
// (snapped to the grid), a block's dot drags a new line to another block, a double click on the
// empty canvas makes a block, Shift and a drag on the canvas selects a box of blocks.

export interface CanvasControls {
  /** Gives the keyboard to the block `key` and brings it into sight. */
  focus: (key: string) => void
}

export type AddKind = 'left' | 'right' | 'below' | 'child' | 'sibling'

export interface SelectedLine {
  from: string
  to: string
}

/** One row of a block's right-click menu. */
export interface BlockAction {
  label: string
  icon?: ReactNode
  shortcut?: string
  tone?: 'default' | 'danger'
  /** A line between this row and the one before. */
  apart?: boolean
  /** Runs once the menu has closed (so it may move the focus). */
  run: () => void
}

/** What a right click was on: a block, or a point of the empty canvas (in canvas units). */
type MenuTarget = { kind: 'block'; key: string } | { kind: 'canvas'; at: { x: number; y: number } }

export interface CanvasProps {
  title: string
  roadmap: Roadmap
  statuses: ReadonlyMap<string, RoadmapNodeStatus>
  next: string | null
  editing: boolean
  /** Blocks can be made (in edit mode, or by entering it): the menu offers "Novo bloco aqui". */
  canCreate: boolean
  /** The rows of a block's right-click menu. */
  blockMenu: (key: string) => BlockAction[]
  selection: ReadonlySet<string>
  line: SelectedLine | null
  /** The block that holds the keyboard's place in the tree. */
  current: string | null
  /** What the screen can ask of the canvas. */
  controls?: Ref<CanvasControls>
  renaming: string | null
  onCurrent: (key: string) => void
  /** Enter or a click on a block (without dragging it). */
  onOpen: (key: string) => void
  onSelect: (keys: string[], how: 'replace' | 'toggle' | 'add') => void
  onSelectLine: (line: SelectedLine | null) => void
  /** A click on the empty canvas (without dragging it). */
  onBackground: () => void
  onMove: (positions: Map<string, { x: number; y: number }>) => void
  onConnect: (from: string, to: string) => void
  /** A double click on the empty canvas in edit mode, or "Novo bloco aqui" (in any mode). */
  onCreateAt: (place: NewPlace) => void
  onAdd: (kind: AddKind, key: string) => void
  onRenameStart: (key: string) => void
  onRename: (key: string, title: string | null) => void
  onLineStyle: (line: SelectedLine, style: RoadmapEdgeStyle) => void
  onLineRemove: (line: SelectedLine) => void
  onDelete: () => void
}

type Gesture =
  | { kind: 'pan'; start: { x: number; y: number }; view: View; moved: boolean; key: string | null }
  | {
      kind: 'drag'
      key: string
      start: { x: number; y: number }
      point: { x: number; y: number }
      from: Map<string, { x: number; y: number }>
      moved: boolean
      toggle: boolean
    }
  | { kind: 'connect'; from: string; point: { x: number; y: number } }
  | { kind: 'box'; start: { x: number; y: number }; point: { x: number; y: number }; add: boolean }
  | { kind: 'pinch'; distance: number; view: View; middle: { x: number; y: number } }

/** Pixels a press may travel and still be a click. */
const CLICK_SLOP = 4

function sizeKey(node: RoadmapNode): string {
  return `${node.kind}\n${node.title}`
}

function StatusMark({ status }: { status: RoadmapNodeStatus }) {
  if (status === null) return null
  return (
    <svg className="rm-mark" viewBox="0 0 16 16" aria-hidden="true" data-status={status}>
      <circle cx="8" cy="8" r="6.5" className="rm-mark-ring" />
      {status === 'done' ? <path d="M5 8.2 7.1 10.3 11 6.2" className="rm-mark-ink" /> : null}
      {status === 'doing' ? (
        <path d="M8 1.5 A6.5 6.5 0 0 1 8 14.5 Z" className="rm-mark-fill" />
      ) : null}
      {status === 'skip' ? <path d="M3.6 12.4 12.4 3.6" className="rm-mark-ink" /> : null}
    </svg>
  )
}

function inField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName))
  )
}

export function RoadmapCanvas(props: CanvasProps) {
  const {
    title,
    roadmap,
    statuses,
    next,
    editing,
    canCreate,
    selection,
    line,
    current,
    controls,
    renaming,
  } = props
  const viewport = useRef<HTMLDivElement>(null)
  const nodes = useRef(new Map<string, HTMLDivElement>())
  const hint = useId()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [view, setViewNow] = useState<View | null>(null)
  /** A wheel's notches gliding the zoom to where they go: the view shown last and the time. */
  const glide = useRef<{ now: View; target: View; time: number; frame: number } | null>(null)
  /** Every move of the view but the glide's own frames ends the glide going on. */
  const setView = useCallback((next: View | ((previous: View | null) => View)) => {
    if (glide.current !== null) cancelAnimationFrame(glide.current.frame)
    glide.current = null
    setViewNow(next)
  }, [])
  const [measured, setMeasured] = useState<ReadonlyMap<string, LayoutSize>>(new Map())
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  /** The block under each of the last two presses: a double click names the first one's block,
   * even when the view moved under the pointer between the two clicks. */
  const presses = useRef<{ key: string | null; time: number }[]>([])
  /** The guess for the wheel's burst going on (see roadmap-wheel). */
  const wheelMemory = useRef<WheelMemory | null>(null)
  /** What the open menu is for, and the action chosen in it (run once it has closed). */
  const [menuFor, setMenuFor] = useState<MenuTarget | null>(null)
  const afterMenu = useRef<(() => void) | null>(null)
  // The blocks come in once, when the canvas first has a size (not when the view first moves).
  const entering = useEntrance(size.width > 0)
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const setGestureBoth = useCallback((next: Gesture | null) => {
    gestureRef.current = next
    setGesture(next)
  }, [])

  // ---- layout --------------------------------------------------------------------------------

  // While blocks are dragged, the layout follows them (their topics come along).
  const shown = useMemo(() => {
    if (gesture?.kind !== 'drag' || !gesture.moved) return roadmap
    return moveNodes(roadmap, dragPositions(gesture))
  }, [gesture, roadmap])

  const layout = useMemo(
    () =>
      layoutRoadmap(shown, {
        size: (node) => measured.get(sizeKey(node)) ?? nodeSize(node),
      }),
    [shown, measured],
  )
  const boxes = layout.boxes
  const order = useMemo(() => readingOrder(roadmap), [roadmap])
  const places = useMemo(() => treePlaces(roadmap), [roadmap])
  const byKey = useMemo(() => new Map(roadmap.nodes.map((node) => [node.key, node])), [roadmap])
  const edges = useMemo(() => roadmapEdges(roadmap), [roadmap])

  // Heights as drawn (a long title wraps): watched, and laid out again when one changes.
  const observer = useMemo(() => {
    if (typeof ResizeObserver === 'undefined') return null
    return new ResizeObserver((entries) => {
      setMeasured((previous) => {
        let next: Map<string, LayoutSize> | null = null
        for (const entry of entries) {
          const element = entry.target as HTMLElement
          const key = element.dataset['size']
          const height = element.offsetHeight
          if (key === undefined || height === 0) continue
          const width = element.offsetWidth
          const known = (next ?? previous).get(key)
          if (known?.height === height && known.width === width) continue
          next ??= new Map(previous)
          next.set(key, { width, height })
        }
        return next ?? previous
      })
    })
  }, [])
  useEffect(
    () => () => {
      observer?.disconnect()
    },
    [observer],
  )

  // ---- the view ------------------------------------------------------------------------------

  useLayoutEffect(() => {
    const element = viewport.current
    if (element === null) return
    const measure = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])

  // Until the person moves it, the view is the one a roadmap opens in.
  const shownView = useMemo(
    () => view ?? (size.width === 0 ? { x: 0, y: 32, k: 1 } : startView(layout.bounds, size)),
    [view, size, layout.bounds],
  )

  const zoomBy = useCallback(
    (factor: number) => {
      setView((previous) =>
        zoomAt(previous ?? shownView, factor, { x: size.width / 2, y: size.height / 2 }),
      )
    },
    [shownView, size, setView],
  )

  const fit = useCallback(() => {
    setView(fitView(layout.bounds, size))
  }, [layout.bounds, size, setView])

  // What the listeners and the screen's controls read at the moment they run.
  const reach = useRef({ boxes, bounds: layout.bounds, shownView })
  useLayoutEffect(() => {
    reach.current = { boxes, bounds: layout.bounds, shownView }
  })

  // A mouse wheel zooms at the pointer, a step of the buttons a notch; a trackpad's scroll pans;
  // Ctrl (or a trackpad's pinch, which comes as Ctrl) zooms smoothly. The page never scrolls.
  useEffect(() => {
    const element = viewport.current
    if (element === null) return
    const onWheel = (event: WheelEvent) => {
      if (inField(event.target)) return
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const kind = classifyWheel(event, event.timeStamp, wheelMemory.current)
      wheelMemory.current = rememberWheel(kind, event.timeStamp)
      if (kind !== 'notch' || reducedMotion()) {
        setView((previous) =>
          wheelView(previous ?? reach.current.shownView, event, kind, at, rect.height),
        )
        return
      }
      // A notch glides there; notches that come while it glides add to where it is going.
      const going = glide.current
      const now = going?.now ?? reach.current.shownView
      const target = wheelView(going?.target ?? now, event, kind, at, rect.height)
      if (going !== null) {
        going.target = target
        return
      }
      const step = (time: number) => {
        const on = glide.current
        if (on === null) return
        const share = 1 - Math.exp(-Math.max(0, time - on.time) / GLIDE_MS)
        const next = glideView(on.now, on.target, share)
        const done = sameView(next, on.target)
        on.now = done ? on.target : next
        on.time = time
        setViewNow(on.now)
        if (done) glide.current = null
        else on.frame = requestAnimationFrame(step)
      }
      glide.current = { now, target, time: performance.now(), frame: requestAnimationFrame(step) }
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      element.removeEventListener('wheel', onWheel)
      if (glide.current !== null) cancelAnimationFrame(glide.current.frame)
      glide.current = null
    }
  }, [setView])
  useImperativeHandle(
    controls,
    () => ({
      focus: (key: string) => {
        const asked = document.activeElement
        // After the change that asked for it (a panel opening beside the canvas) is laid out.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            // The person moved to another block meanwhile (with the keyboard): that one keeps it.
            const moved = document.activeElement
            if (moved !== asked && moved instanceof HTMLElement && moved.closest('[data-key]')) {
              return
            }
            const now = reach.current
            const box = now.boxes.get(key)
            const element = viewport.current
            const size = { width: element?.clientWidth ?? 0, height: element?.clientHeight ?? 0 }
            if (box !== undefined && size.width > 0) {
              // Opening a side panel can shrink the canvas before ResizeObserver reports it.
              setView((previous) => revealView(previous ?? startView(now.bounds, size), box, size))
            }
            // A field that took the focus meanwhile (the block's name, on a double click) keeps it.
            const active = document.activeElement
            if (active instanceof HTMLElement && active.closest('input, textarea, select') !== null)
              return
            nodes.current.get(key)?.focus({ preventScroll: true })
          })
        })
      },
    }),
    [setView],
  )

  // ---- pointer -------------------------------------------------------------------------------

  const local = (event: { clientX: number; clientY: number }) => {
    const rect = viewport.current?.getBoundingClientRect()
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return
    const target = event.target as HTMLElement
    if (target.closest('button, input, textarea, select, a, [data-control]') !== null) return
    const point = local(event)
    presses.current = [
      ...presses.current.slice(-1),
      {
        key: target.closest<HTMLElement>('[data-key]')?.dataset['key'] ?? null,
        time: event.timeStamp,
      },
    ]
    pointers.current.set(event.pointerId, point)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      if (a !== undefined && b !== undefined) {
        setGestureBoth({
          kind: 'pinch',
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          view: shownView,
          middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        })
      }
      return
    }
    const at = toCanvas(shownView, point)
    const handle = target.closest<HTMLElement>('[data-handle]')
    if (editing && handle !== null) {
      const from = handle.dataset['handle'] ?? ''
      setGestureBoth({ kind: 'connect', from, point: at })
      return
    }
    const lineHit = target.closest<SVGElement>('[data-line]')
    if (editing && lineHit !== null) {
      const [from = '', to = ''] = (lineHit.dataset['line'] ?? '').split('\n')
      props.onSelectLine({ from, to })
      return
    }
    const nodeElement = target.closest<HTMLElement>('[data-key]')
    const key = nodeElement?.dataset['key'] ?? null
    if (editing && key !== null && event.button === 0) {
      const toggle = event.shiftKey || event.metaKey || event.ctrlKey
      const keys = toggle || selection.has(key) ? [...selection, key] : [key]
      const from = new Map<string, { x: number; y: number }>()
      for (const moving of new Set(keys)) {
        const box = boxes.get(moving)
        if (box !== undefined) from.set(moving, { x: box.x, y: box.y })
      }
      setGestureBoth({ kind: 'drag', key, start: at, point: at, from, moved: false, toggle })
      return
    }
    if (editing && event.shiftKey && key === null) {
      setGestureBoth({ kind: 'box', start: at, point: at, add: true })
      return
    }
    setGestureBoth({ kind: 'pan', start: point, view: shownView, moved: false, key })
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const now = gestureRef.current
    if (now === null) return
    const point = local(event)
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, point)
    switch (now.kind) {
      case 'pinch': {
        const [a, b] = [...pointers.current.values()]
        if (a === undefined || b === undefined || now.distance === 0) return
        const distance = Math.hypot(a.x - b.x, a.y - b.y)
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const zoomed = zoomAt(now.view, distance / now.distance, now.middle)
        setView({
          ...zoomed,
          x: zoomed.x + middle.x - now.middle.x,
          y: zoomed.y + middle.y - now.middle.y,
        })
        return
      }
      case 'pan': {
        const dx = point.x - now.start.x
        const dy = point.y - now.start.y
        if (!now.moved && Math.hypot(dx, dy) < CLICK_SLOP) return
        if (!now.moved) setGestureBoth({ ...now, moved: true })
        setView({ ...now.view, x: now.view.x + dx, y: now.view.y + dy })
        return
      }
      case 'drag': {
        const at = toCanvas(shownView, point)
        const dx = at.x - now.start.x
        const dy = at.y - now.start.y
        if (!now.moved && Math.hypot(dx * shownView.k, dy * shownView.k) < CLICK_SLOP) return
        setGestureBoth({ ...now, moved: true, point: at })
        return
      }
      case 'connect':
        setGestureBoth({ ...now, point: toCanvas(shownView, point) })
        return
      case 'box': {
        const at = toCanvas(shownView, point)
        setGestureBoth({ ...now, point: at })
        return
      }
    }
  }

  const finish = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    pointers.current.delete(event.pointerId)
    const now = gestureRef.current
    if (now === null) return
    if (now.kind === 'pinch') {
      if (pointers.current.size === 0) setGestureBoth(null)
      return
    }
    setGestureBoth(null)
    if (cancelled) return
    switch (now.kind) {
      case 'pan':
        if (now.moved) return
        if (now.key !== null) {
          props.onCurrent(now.key)
          props.onOpen(now.key)
        } else props.onBackground()
        return
      case 'drag':
        if (now.moved) {
          props.onMove(dragPositions(now))
          return
        }
        props.onCurrent(now.key)
        if (now.toggle) props.onSelect([now.key], 'toggle')
        else {
          props.onSelect([now.key], 'replace')
          props.onOpen(now.key)
        }
        return
      case 'connect': {
        const to = boxAt(now.point, boxes)
        if (to !== null && to !== now.from) props.onConnect(now.from, to)
        return
      }
      case 'box':
        props.onSelect(
          boxesIn(rectBetween(now.start, now.point), boxes),
          now.add ? 'add' : 'replace',
        )
        return
    }
  }

  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!editing) return
    const target = event.target as HTMLElement
    if (target.closest('button, input, textarea, select, a, [data-control]') !== null) return
    const [first] = presses.current
    const pressed = first !== undefined && event.timeStamp - first.time < 800 ? first.key : null
    const key = pressed ?? target.closest<HTMLElement>('[data-key]')?.dataset['key']
    if (key !== undefined) {
      props.onRenameStart(key)
      return
    }
    if (target.closest('[data-line]') !== null) return
    createAt(toCanvas(shownView, local(event)))
  }

  /** Makes a block centered on the canvas point `at` (where in the tree: see placeNew). */
  const createAt = (at: { x: number; y: number }) => {
    const height = LAYOUT.padding * 2 + LAYOUT.lineHeight
    props.onCreateAt(
      placeNew(roadmap, boxes, at, {
        main: { width: LAYOUT.mainWidth, height },
        topic: { width: LAYOUT.topicWidth, height },
      }),
    )
  }

  // ---- the right-click menu ------------------------------------------------------------------

  // Runs before the menu's own handler, which opens it at the pointer. Controls drawn over the
  // canvas (the zoom, a block's name being typed) stop the event first and keep the browser's menu.
  const onContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    // A long press of a finger opens the menu too: the press is no longer a click or a pan.
    pointers.current.clear()
    setGestureBoth(null)
    const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset['key']
    afterMenu.current = null
    if (key !== undefined && props.blockMenu(key).length > 0) {
      setMenuFor({ kind: 'block', key })
      if (latest.current.current !== key) latest.current.onCurrent(key)
      return
    }
    if (key !== undefined || !canCreate) {
      // Nothing to offer (the empty canvas of a roadmap that can only be read): no menu at all,
      // neither ours (an empty one) nor the browser's (which has nothing for a drawing).
      event.preventDefault()
      setMenuFor(null)
      return
    }
    setMenuFor({ kind: 'canvas', at: toCanvas(shownView, local(event)) })
  }

  // Shift+F10 or the menu key on a block opens its menu under it, as a right click would.
  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (element === null) return
    event.preventDefault()
    const box = element.getBoundingClientRect()
    element.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left + Math.min(32, box.width / 2),
        clientY: box.bottom - 4,
      }),
    )
  }

  /** The action chosen in the menu runs once it has closed (see onCloseAutoFocus below). */
  const choose = (run: () => void) => {
    afterMenu.current = run
  }

  const menuRows: ReactNode = (() => {
    if (menuFor === null) return null
    if (menuFor.kind === 'canvas') {
      const at = menuFor.at
      return (
        <ContextMenuItem
          icon={<SquarePlus aria-hidden="true" />}
          onSelect={() => {
            choose(() => {
              createAt(at)
            })
          }}
        >
          {text.createHere}
        </ContextMenuItem>
      )
    }
    return props.blockMenu(menuFor.key).map((action, at) => (
      <BlockRow
        key={action.label}
        action={action}
        first={at === 0}
        onSelect={() => {
          choose(action.run)
        }}
      />
    ))
  })()
  const menuLabel =
    menuFor?.kind === 'block'
      ? text.panel(byKey.get(menuFor.key)?.title ?? menuFor.key)
      : text.canvasMenu

  // ---- keyboard ------------------------------------------------------------------------------

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset['key']
    if (key === undefined) return
    const { onCurrent, onOpen, onRenameStart, onDelete, onMove } = latest.current
    if (isNavKey(event.key)) {
      event.preventDefault()
      if (editing && event.shiftKey && event.key.startsWith('Arrow')) {
        // Shift and an arrow nudge the selected blocks one step of the grid.
        const keys = selection.size > 0 ? [...selection] : [key]
        const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
        const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
        const positions = new Map<string, { x: number; y: number }>()
        for (const moving of keys) {
          const box = boxes.get(moving)
          if (box !== undefined) {
            positions.set(moving, { x: snap(box.x) + dx * 16, y: snap(box.y) + dy * 16 })
          }
        }
        onMove(positions)
        return
      }
      const to = moveFrom(roadmap, boxes, key, event.key)
      if (to === null) return
      onCurrent(to)
      const box = boxes.get(to)
      if (box !== undefined) setView((previous) => revealView(previous ?? shownView, box, size))
      nodes.current.get(to)?.focus({ preventScroll: true })
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onCurrent(key)
      if (editing) props.onSelect([key], 'replace')
      onOpen(key)
      return
    }
    if (editing && event.key === 'F2') {
      event.preventDefault()
      onRenameStart(key)
      return
    }
    if (editing && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault()
      if (!selection.has(key)) props.onSelect([key], 'replace')
      onDelete()
    }
  }

  // ---- drawing -------------------------------------------------------------------------------

  const tabbable = current !== null && byKey.has(current) ? current : (order[0] ?? null)
  const world = `translate(${String(shownView.x)}px, ${String(shownView.y)}px) scale(${String(shownView.k)})`
  const pad = 400
  const lineBounds: Rect = {
    x: layout.bounds.x - pad,
    y: layout.bounds.y - pad,
    width: layout.bounds.width + pad * 2,
    height: layout.bounds.height + pad * 2,
  }
  const screenOf = (box: Rect) => ({
    x: box.x * shownView.k + shownView.x,
    y: box.y * shownView.k + shownView.y,
    width: box.width * shownView.k,
    height: box.height * shownView.k,
  })
  const single = selection.size === 1 ? [...selection][0] : undefined
  const singleBox = single === undefined ? undefined : boxes.get(single)
  const singleNode = single === undefined ? undefined : byKey.get(single)
  const lineCurve = (() => {
    if (line === null) return null
    const a = boxes.get(line.from)
    const b = boxes.get(line.to)
    return a === undefined || b === undefined ? null : curveBetween(a, b)
  })()
  const selectedEdge =
    line === null
      ? undefined
      : edges.find(
          (edge) =>
            (edge.from === line.from && edge.to === line.to) ||
            (edge.from === line.to && edge.to === line.from),
        )
  const renameBox = renaming === null ? undefined : boxes.get(renaming)
  const renameNode = renaming === null ? undefined : byKey.get(renaming)

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={viewport}
          className="rm-canvas"
          data-editing={editing || undefined}
          data-gesture={gesture?.kind}
          style={{
            backgroundSize: `${String(16 * shownView.k)}px ${String(16 * shownView.k)}px`,
            backgroundPosition: `${String(shownView.x)}px ${String(shownView.y)}px`,
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => {
            finish(event, false)
          }}
          onPointerCancel={(event) => {
            finish(event, true)
          }}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onKeyDown={onMenuKey}
        >
          <div
            className="rm-world"
            style={{ transform: world }}
            data-entering={entering || undefined}
          >
            <svg
              className="rm-lines"
              aria-hidden="true"
              style={{
                left: lineBounds.x,
                top: lineBounds.y,
                width: lineBounds.width,
                height: lineBounds.height,
              }}
              viewBox={`${String(lineBounds.x)} ${String(lineBounds.y)} ${String(lineBounds.width)} ${String(lineBounds.height)}`}
            >
              {edges.map((edge) => {
                const a = boxes.get(edge.from)
                const b = boxes.get(edge.to)
                if (a === undefined || b === undefined) return null
                const curve = curveBetween(a, b)
                const chosen =
                  line !== null &&
                  ((line.from === edge.from && line.to === edge.to) ||
                    (line.from === edge.to && line.to === edge.from))
                const depth = Math.max(a.depth, b.depth)
                return (
                  <g
                    key={`${edge.from}\n${edge.to}`}
                    className="rm-line"
                    data-style={edge.style}
                    data-implied={edge.implied || undefined}
                    data-chosen={chosen || undefined}
                    style={{ '--depth': depth } as CSSProperties}
                  >
                    <path d={curve.d} className="rm-line-path" />
                    {editing ? (
                      <path
                        d={curve.d}
                        className="rm-line-hit"
                        data-line={`${edge.from}\n${edge.to}`}
                      />
                    ) : null}
                  </g>
                )
              })}
              {gesture?.kind === 'connect'
                ? (() => {
                    const a = boxes.get(gesture.from)
                    if (a === undefined) return null
                    const target = boxAt(gesture.point, boxes)
                    const b =
                      target !== null && target !== gesture.from
                        ? boxes.get(target)
                        : { x: gesture.point.x, y: gesture.point.y, width: 0, height: 0 }
                    if (b === undefined) return null
                    return <path d={curveBetween(a, b).d} className="rm-line-draft" />
                  })()
                : null}
            </svg>
            <div
              className="rm-tree"
              role="tree"
              aria-label={text.canvas(title)}
              aria-describedby={hint}
              aria-multiselectable={editing || undefined}
              onKeyDown={onKeyDown}
            >
              {order.map((key, index) => {
                const node = byKey.get(key)
                const box = boxes.get(key)
                const place = places.get(key)
                if (node === undefined || box === undefined || place === undefined) return null
                const status = statuses.get(key) ?? null
                return (
                  <div
                    key={key}
                    ref={(element) => {
                      if (element === null) return
                      nodes.current.set(key, element)
                      observer?.observe(element)
                      return () => {
                        observer?.unobserve(element)
                        if (nodes.current.get(key) === element) nodes.current.delete(key)
                      }
                    }}
                    data-size={sizeKey(node)}
                    role="treeitem"
                    aria-label={nodeLabel(node.title, status, key === next)}
                    aria-level={place.level}
                    aria-posinset={place.position}
                    aria-setsize={place.siblings}
                    {...(place.children.length > 0 ? { 'aria-expanded': true } : {})}
                    {...(editing ? { 'aria-selected': selection.has(key) } : {})}
                    tabIndex={key === tabbable ? 0 : -1}
                    className="rm-node"
                    data-key={key}
                    data-kind={node.kind}
                    data-status={status ?? undefined}
                    data-next={key === next || undefined}
                    data-selected={(editing && selection.has(key)) || undefined}
                    data-side={box.side}
                    style={
                      {
                        transform: `translate(${String(box.x)}px, ${String(box.y)}px)`,
                        width: node.kind === 'main' ? LAYOUT.mainWidth : LAYOUT.topicWidth,
                        '--depth': box.depth,
                        '--i': Math.min(index, 24),
                      } as CSSProperties
                    }
                    onFocus={() => {
                      if (latest.current.current !== key) latest.current.onCurrent(key)
                    }}
                  >
                    <span className="rm-node-title">
                      {node.title.trim() === '' ? '—' : node.title}
                    </span>
                    {key === next ? (
                      // The word is drawn by CSS: the block's name already says "próximo", and the
                      // visible text stays the block's own name.
                      <span
                        className="rm-next-badge"
                        data-label={text.nextBadge}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="rm-node-mark" key={status ?? 'none'} data-pop="">
                      <StatusMark status={status} />
                    </span>
                    {editing ? (
                      <>
                        <span
                          className="rm-handle"
                          data-handle={key}
                          data-at="left"
                          aria-hidden="true"
                        />
                        <span
                          className="rm-handle"
                          data-handle={key}
                          data-at="right"
                          aria-hidden="true"
                        />
                      </>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Controls drawn over the canvas at screen size, whatever the zoom. A right click on one
          keeps the browser's menu (a block's name being typed can be pasted into). */}
          <div className="rm-overlay" onContextMenu={keepBrowserMenu}>
            {gesture?.kind === 'box'
              ? (() => {
                  const rect = screenOf(rectBetween(gesture.start, gesture.point))
                  return (
                    <div
                      className="rm-box"
                      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
                    />
                  )
                })()
              : null}
            {editing &&
            singleBox !== undefined &&
            singleNode !== undefined &&
            gesture === null &&
            renaming === null ? (
              <AddButtons
                node={singleNode}
                box={screenOf(singleBox)}
                side={singleBox.side}
                onAdd={props.onAdd}
              />
            ) : null}
            {editing && lineCurve !== null && line !== null && selectedEdge !== undefined ? (
              <div
                className="rm-line-bar"
                data-control=""
                role="toolbar"
                aria-label={text.lineStyle}
                style={{
                  left: lineCurve.middle.x * shownView.k + shownView.x,
                  top: lineCurve.middle.y * shownView.k + shownView.y,
                }}
                data-panel-in=""
              >
                <button
                  type="button"
                  className="rm-chip"
                  aria-pressed={selectedEdge.style === 'solid'}
                  onClick={() => {
                    props.onLineStyle(line, 'solid')
                  }}
                >
                  {text.solid}
                </button>
                <button
                  type="button"
                  className="rm-chip"
                  aria-pressed={selectedEdge.style === 'dotted'}
                  onClick={() => {
                    props.onLineStyle(line, 'dotted')
                  }}
                >
                  {text.dotted}
                </button>
                {selectedEdge.implied ? null : (
                  <IconButton
                    label={text.removeLine}
                    icon={<Trash2 />}
                    className="rm-line-remove"
                    onClick={() => {
                      props.onLineRemove(line)
                    }}
                  />
                )}
              </div>
            ) : null}
            {renaming !== null && renameBox !== undefined && renameNode !== undefined ? (
              <RenameField
                key={renaming}
                node={renameNode}
                box={screenOf(renameBox)}
                onDone={(value) => {
                  props.onRename(renameNode.key, value)
                }}
              />
            ) : null}
          </div>

          {roadmap.nodes.length === 0 ? (
            <p className="rm-canvas-empty">
              {editing
                ? text.emptyCanvasEdit
                : canCreate
                  ? text.emptyCanvasCreate
                  : text.emptyCanvas}
            </p>
          ) : null}
          {editing ? <p className="rm-edit-hint">{text.editHint}</p> : null}
          <p id={hint} className="ui-visually-hidden">
            {text.canvasHint}
          </p>

          <div className="rm-zoom" data-control="" onContextMenu={keepBrowserMenu}>
            <IconButton
              label={text.zoomOut}
              icon={<Minus />}
              disabled={shownView.k <= ZOOM.min + 0.001}
              onClick={() => {
                zoomBy(1 / ZOOM.step)
              }}
            />
            <span className="rm-zoom-level" aria-live="polite">
              <span className="ui-visually-hidden">
                {text.zoomLevel(Math.round(shownView.k * 100))}
              </span>
              <span aria-hidden="true">{Math.round(shownView.k * 100)}%</span>
            </span>
            <IconButton
              label={text.zoomIn}
              icon={<Plus />}
              disabled={shownView.k >= ZOOM.max - 0.001}
              onClick={() => {
                zoomBy(ZOOM.step)
              }}
            />
            <IconButton label={text.fit} icon={<Maximize />} onClick={fit} />
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        label={menuLabel}
        onCloseAutoFocus={(event) => {
          // A chosen action takes the focus where it goes (a new block's name); Esc, or a click
          // away, gives it back to where it was.
          const run = afterMenu.current
          afterMenu.current = null
          if (run === null) return
          event.preventDefault()
          run()
        }}
      >
        {menuRows}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Keeps a right click on a control for the browser, away from the canvas's menu. */
function keepBrowserMenu(event: ReactMouseEvent) {
  event.stopPropagation()
}

function BlockRow({
  action,
  first,
  onSelect,
}: {
  action: BlockAction
  first: boolean
  onSelect: () => void
}) {
  return (
    <>
      {action.apart === true && !first ? <ContextMenuSeparator /> : null}
      <ContextMenuItem
        icon={action.icon}
        {...(action.shortcut === undefined ? {} : { shortcut: action.shortcut })}
        {...(action.tone === undefined ? {} : { tone: action.tone })}
        onSelect={onSelect}
      >
        {action.label}
      </ContextMenuItem>
    </>
  )
}

/** Where the blocks of a drag are now: each where it started, moved by the drag, on the grid. */
function dragPositions(
  gesture: Extract<Gesture, { kind: 'drag' }>,
): Map<string, { x: number; y: number }> {
  const dx = gesture.point.x - gesture.start.x
  const dy = gesture.point.y - gesture.start.y
  const positions = new Map<string, { x: number; y: number }>()
  for (const [key, from] of gesture.from)
    positions.set(key, { x: snap(from.x + dx), y: snap(from.y + dy) })
  return positions
}

function AddButtons({
  node,
  box,
  side,
  onAdd,
}: {
  node: RoadmapNode
  box: Rect
  side: LayoutBox['side']
  onAdd: (kind: AddKind, key: string) => void
}) {
  const middle = box.y + box.height / 2
  const buttons: { kind: AddKind; label: string; x: number; y: number }[] =
    node.kind === 'main'
      ? [
          { kind: 'left', label: text.addLeft, x: box.x - 22, y: middle },
          { kind: 'right', label: text.addRight, x: box.x + box.width + 22, y: middle },
          {
            kind: 'below',
            label: text.addBelow,
            x: box.x + box.width / 2,
            y: box.y + box.height + 22,
          },
        ]
      : [
          {
            kind: 'child',
            label: text.addChild,
            x: side === 'left' ? box.x - 22 : box.x + box.width + 22,
            y: middle,
          },
          {
            kind: 'sibling',
            label: text.addSibling,
            x: box.x + box.width / 2,
            y: box.y + box.height + 22,
          },
        ]
  return (
    <>
      {buttons.map((button) => (
        <div
          key={button.kind}
          className="rm-add"
          data-control=""
          style={{ left: button.x, top: button.y }}
          data-pop=""
        >
          <IconButton
            label={button.label}
            icon={button.kind === 'child' ? <CornerDownRight /> : <Plus />}
            onClick={() => {
              onAdd(button.kind, node.key)
            }}
          />
        </div>
      ))}
    </>
  )
}

function RenameField({
  node,
  box,
  onDone,
}: {
  node: RoadmapNode
  box: Rect
  onDone: (value: string | null) => void
}) {
  const [value, setValue] = useState(node.title)
  const done = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  const end = (result: string | null) => {
    if (done.current) return
    done.current = true
    onDone(result)
  }
  return (
    <input
      ref={input}
      className="rm-rename ui-input"
      data-control=""
      aria-label={text.rename}
      title={text.renameHint}
      value={value}
      maxLength={200}
      style={{ left: box.x, top: box.y + box.height / 2, width: Math.max(box.width, 200) }}
      onChange={(event) => {
        setValue(event.target.value)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          end(value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          end(null)
        }
      }}
      onBlur={() => {
        end(value)
      }}
    />
  )
}
