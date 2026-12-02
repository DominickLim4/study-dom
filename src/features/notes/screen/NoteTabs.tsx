import { CircleAlert, Clock, Columns2, X } from 'lucide-react'
import {
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { VaultPath } from '@/platform/types'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/ui'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import { notesStrings } from '@/features/notes/strings'
import type { BufferEntry, NotesWorkspace } from '@/features/notes/workspace/workspace'
import { shownTitle, useTypedNotesVersion, type TypedNotes } from '@/features/notes/slots'

const text = notesStrings.tabs
const DRAG_TYPE = 'application/x-study-dom-tab'

/** The id of the panel a group's selected tab controls; `prefix` keeps groups apart. */
export function panelId(prefix: string): string {
  return `${prefix}-panel`
}

export function tabId(prefix: string, index: number): string {
  return `${prefix}-tab-${String(index)}`
}

export interface NoteTabsProps {
  workspace: NotesWorkspace
  /** The group of tabs shown. */
  group: string
  /** Makes the element ids of this strip unique on the page. */
  idPrefix: string
  /** The tab shown; null on the list of recent notes. */
  current: VaultPath | null
  noteHref: (path: VaultPath) => string
  listHref: string
  onClose: (path: VaultPath) => void
  /** Opens a tab's note beside this view (offered in the tab's menu when given). */
  onOpenBeside?: (path: VaultPath) => void
  /** A tab of another group was dropped here, at `index`. */
  onAdopt?: (path: VaultPath, index: number) => void
  /** Controls at the end of the strip. */
  end?: ReactNode
  /** Titles of typed notes (lessons, courses…), shown instead of file names. */
  types?: TypedNotes | null
}

function TabState({ buffer }: { buffer: NoteBuffer }) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  if (
    view.status.kind === 'conflict' ||
    view.status.kind === 'missing' ||
    view.status.kind === 'error'
  ) {
    return <CircleAlert className="note-tab-alert" aria-hidden="true" />
  }
  return view.unsaved ? <span className="note-tab-dot" aria-hidden="true" /> : null
}

function stateOf(entry: BufferEntry | undefined): NoteBuffer | null {
  return entry?.kind === 'ready' ? entry.buffer : null
}

/**
 * The open notes as tabs: a tab list with one tab stop; arrows move between tabs, Enter opens,
 * Delete closes, Alt+Shift+arrows move a tab. Tabs can also be dragged into another order.
 */
export function NoteTabs({
  workspace,
  group,
  idPrefix,
  current,
  noteHref,
  listHref,
  onClose,
  onOpenBeside,
  onAdopt,
  end,
  types,
}: NoteTabsProps) {
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const list = useRef<HTMLDivElement>(null)
  const [menuPath, setMenuPath] = useState<VaultPath | null>(null)
  const [dragging, setDragging] = useState<VaultPath | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  // The position the indicator shows, kept in step with every dragover: the drop goes there even
  // when the browser delivers it to the tab list rather than to a tab (the gap between tabs, or
  // Firefox targeting the list when the drop follows the first dragover at once).
  const dropIndex = useRef<number | null>(null)
  const showDrop = (index: number | null) => {
    dropIndex.current = index
    setDropAt(index)
  }
  const tabs = snapshot.groups.get(group)?.tabs ?? []
  const focusTab = (index: number) => {
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>, index: number, path: VaultPath) => {
    if (
      event.altKey &&
      event.shiftKey &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault()
      const to = index + (event.key === 'ArrowLeft' ? -1 : 1)
      workspace.move(path, to)
      requestAnimationFrame(() => {
        focusTab(Math.max(0, Math.min(tabs.length - 1, to)))
      })
      return
    }
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else if (event.key === 'Delete') {
      event.preventDefault()
      onClose(path)
      return
    } else if (event.key === ' ') {
      event.preventDefault()
      event.currentTarget.click()
      return
    }
    if (next === null) return
    event.preventDefault()
    focusTab(next)
  }

  const indexFromEvent = (event: DragEvent<HTMLElement>, index: number) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientX < box.left + box.width / 2 ? index : index + 1
  }

  useTypedNotesVersion(types ?? null)
  const titleOf = (path: VaultPath) => shownTitle(types?.get(path) ?? null, path)
  const menuTitle = menuPath === null ? '' : titleOf(menuPath)
  return (
    <div className="note-tabbar">
      <a
        className="note-tab-home"
        href={listHref}
        aria-label={text.recent}
        title={text.recent}
        aria-current={current === null ? 'page' : undefined}
      >
        <Clock aria-hidden="true" />
      </a>
      <ContextMenu
        onOpenChange={(open) => {
          if (!open) setMenuPath(null)
        }}
      >
        <ContextMenuTrigger asChild>
          <div
            ref={list}
            className="note-tabs"
            role="tablist"
            onContextMenu={(event) => {
              const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-path]')
              const path = tab?.dataset['path']
              // Only a tab has a menu; the rest of the strip keeps the browser's.
              if (path === undefined) {
                event.preventDefault()
                return
              }
              setMenuPath(path)
            }}
            aria-label={text.label}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
              // Over the strip past the last tab (or an empty strip): the drop goes at the end.
              if (dropIndex.current === null) {
                if (event.target !== event.currentTarget) return
                showDrop(tabs.length)
              }
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) showDrop(null)
            }}
            onDrop={(event) => {
              const moved = event.dataTransfer.getData(DRAG_TYPE)
              const at = dropIndex.current
              if (moved === '' || at === null) return
              event.preventDefault()
              const from = tabs.indexOf(moved)
              if (from === -1) onAdopt?.(moved, at)
              else workspace.move(moved, from < at ? at - 1 : at)
              setDragging(null)
              showDrop(null)
            }}
          >
            {tabs.map((path, index) => {
              const selected = path === current
              const focusable = selected || (current === null && index === 0)
              const title = titleOf(path)
              return (
                <div
                  key={path}
                  className="note-tab"
                  data-path={path}
                  data-selected={selected || undefined}
                  data-dragging={dragging === path || undefined}
                  data-drop={
                    dropAt === index
                      ? 'before'
                      : dropAt === index + 1 && index === tabs.length - 1
                        ? 'after'
                        : undefined
                  }
                  role="presentation"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(DRAG_TYPE, path)
                    event.dataTransfer.effectAllowed = 'move'
                    setDragging(path)
                  }}
                  onDragEnd={() => {
                    setDragging(null)
                    showDrop(null)
                  }}
                  onDragOver={(event) => {
                    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    showDrop(indexFromEvent(event, index))
                  }}
                >
                  <a
                    role="tab"
                    id={tabId(idPrefix, index)}
                    aria-controls={selected ? panelId(idPrefix) : undefined}
                    href={noteHref(path)}
                    className="note-tab-link"
                    aria-selected={selected}
                    aria-keyshortcuts="Delete Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"
                    aria-description={text.moveHint}
                    tabIndex={focusable ? 0 : -1}
                    title={path}
                    draggable={false}
                    onKeyDown={(event) => {
                      onKeyDown(event, index, path)
                    }}
                  >
                    <span className="note-tab-title">{title}</span>
                    {(() => {
                      const buffer = stateOf(snapshot.entries.get(path))
                      return buffer === null ? null : <TabState buffer={buffer} />
                    })()}
                  </a>
                  {/* For the pointer only: a tab list holds only tabs, and the keyboard and
                      assistive technology close a tab with Delete (announced on the tab) or its
                      menu. It never takes the focus. */}
                  <button
                    type="button"
                    className="note-tab-close"
                    aria-hidden="true"
                    title={text.close(title)}
                    tabIndex={-1}
                    onMouseDown={(event) => {
                      event.preventDefault()
                    }}
                    onClick={() => {
                      onClose(path)
                    }}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              )
            })}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent label={menuTitle}>
          {onOpenBeside === undefined ? null : (
            <>
              <ContextMenuItem
                icon={<Columns2 aria-hidden="true" />}
                onSelect={() => {
                  if (menuPath !== null) onOpenBeside(menuPath)
                }}
              >
                {text.openBeside}
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem
            icon={<X aria-hidden="true" />}
            shortcut="Delete"
            onSelect={() => {
              if (menuPath !== null) onClose(menuPath)
            }}
          >
            {text.closeTab}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {end}
    </div>
  )
}
