import { FolderTree, PanelLeftClose, PanelRightClose, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton } from '@/ui'
import { reducedMotion } from '@/ui/motion'
import type { Route } from '@/app/router'
import { SidebarFiles } from '@/app/shell/SidebarFiles'
import { strings } from '@/app/strings'
import type { NotesSide } from './layout'
import { useBesidePrefs, usePanes } from './panes-host'

const text = strings.beside

/** Below this width of the notes beside a course, their tree is a drawer instead of a column. */
export const BESIDE_TREE_MIN_WIDTH = 480

/**
 * The notes beside a course: their pane with the notes' tree on its outer edge, so the course,
 * the note and the tree read from the middle outwards. The side is the layout's (the notes' pane
 * order); the DOM follows it, so the keyboard meets things in the order they are seen. The tree
 * folds away on its own (this device's prefs), apart from the app's sidebar and the course's
 * topics; folded, a rail keeps the button that brings it back.
 */
export function BesideNotes({
  side,
  notesId,
  route,
  apple,
  children,
}: {
  side: NotesSide
  notesId: string
  route: Route
  apple: boolean
  /** The notes' pane (its slot). */
  children: ReactNode
}) {
  const panes = usePanes()
  const root = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const drawerId = useId()
  const treeId = useId()
  const railButton = useRef<HTMLButtonElement>(null)
  const hideButton = useRef<HTMLButtonElement>(null)
  const { tree: treeShown } = useBesidePrefs()
  // Where the keyboard goes once the tree has folded or come back (only after the button is used).
  const focusAfter = useRef<'rail' | 'hide' | null>(null)

  useLayoutEffect(() => {
    const element = root.current
    if (element === null) return
    const measure = () => {
      const width = element.getBoundingClientRect().width
      if (width > 0) setNarrow(width < BESIDE_TREE_MIN_WIDTH)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])

  // The notes come in from their own side (the swap replays it); not under reduced motion.
  useLayoutEffect(() => {
    const element = root.current
    if (element === null || reducedMotion() || typeof element.animate !== 'function') return
    const from = side === 'right' ? 24 : -24
    element.animate(
      [
        { opacity: 0, transform: `translateX(${String(from)}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [side])

  // A drawer that closes gives the keyboard back to its button.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !drawer) railButton.current?.focus({ preventScroll: true })
    if (!wasOpen.current && drawer) {
      document
        .getElementById(drawerId)
        ?.querySelector<HTMLElement>('[aria-current="page"], [role="treeitem"], button')
        ?.focus({ preventScroll: true })
    }
    wasOpen.current = drawer
  }, [drawer, drawerId])
  if (!narrow && drawer) setDrawer(false)

  const column = !narrow && treeShown
  useEffect(() => {
    const target = focusAfter.current
    if (target === null) return
    focusAfter.current = null
    if (target === 'hide' && column) hideButton.current?.focus({ preventScroll: true })
    if (target === 'rail' && !column) railButton.current?.focus({ preventScroll: true })
  }, [column])
  const setTree = (shown: boolean) => {
    focusAfter.current = shown ? 'hide' : 'rail'
    panes.beside.set({ tree: shown })
  }
  const files = (
    <SidebarFiles
      route={route}
      apple={apple}
      onNavigate={() => {
        setDrawer(false)
      }}
    />
  )
  const HideIcon = side === 'right' ? PanelRightClose : PanelLeftClose

  const treePart = column ? (
    <aside key="tree" id={treeId} className="app-beside-tree" aria-label={text.tree}>
      <div className="app-beside-tree-head">
        <p className="app-beside-tree-title">{text.tree}</p>
        <IconButton
          ref={hideButton}
          label={text.hideTree}
          icon={<HideIcon />}
          aria-expanded={true}
          aria-controls={treeId}
          onClick={() => {
            setTree(false)
          }}
        />
      </div>
      <div className="app-beside-tree-body">{files}</div>
    </aside>
  ) : (
    <div key="rail" className="app-beside-rail">
      <IconButton
        ref={railButton}
        label={text.showTree}
        icon={<FolderTree />}
        aria-expanded={narrow ? drawer : false}
        aria-controls={narrow ? drawerId : undefined}
        onClick={() => {
          if (narrow) setDrawer((open) => !open)
          else setTree(true)
        }}
      />
    </div>
  )

  return (
    <div
      ref={root}
      className="app-beside"
      data-notes-side={side}
      data-tree={column ? 'column' : narrow ? 'drawer' : 'hidden'}
      // The tree belongs to the notes' pane: using it focuses that pane, so what it opens goes there.
      onPointerDownCapture={() => {
        if (panes.store.getSnapshot().focused !== notesId) panes.focus(notesId)
      }}
      onFocusCapture={() => {
        if (panes.store.getSnapshot().focused !== notesId) panes.focus(notesId)
      }}
    >
      <div className="app-beside-tile">
        {side === 'left' ? treePart : null}
        <div key="pane" className="app-beside-pane">
          {children}
        </div>
        {side === 'right' ? treePart : null}
        {narrow && drawer ? (
          <>
            <div
              className="app-beside-scrim"
              aria-hidden="true"
              onClick={() => {
                setDrawer(false)
              }}
            />
            <div
              id={drawerId}
              className="app-beside-drawer"
              role="dialog"
              aria-label={text.tree}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  setDrawer(false)
                }
              }}
            >
              <div className="app-beside-tree-head">
                <p className="app-beside-tree-title">{text.tree}</p>
                <IconButton
                  label={text.closeTree}
                  icon={<X />}
                  onClick={() => {
                    setDrawer(false)
                  }}
                />
              </div>
              <div className="app-beside-tree-body">{files}</div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
