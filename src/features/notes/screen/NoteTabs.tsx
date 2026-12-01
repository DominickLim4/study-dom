import { CircleAlert, Clock, X } from 'lucide-react'
import { useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent } from 'react'
import type { VaultPath } from '@/platform/types'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import { notesStrings } from '@/features/notes/strings'
import type { BufferEntry, NotesWorkspace } from '@/features/notes/workspace/workspace'
import { noteTitle } from './NoteView'

const text = notesStrings.tabs
const DRAG_TYPE = 'application/x-study-dom-tab'

export const NOTE_PANEL_ID = 'note-panel'

export function tabId(index: number): string {
  return `note-tab-${String(index)}`
}

export interface NoteTabsProps {
  workspace: NotesWorkspace
  /** The tab shown; null on the list of recent notes. */
  current: VaultPath | null
  noteHref: (path: VaultPath) => string
  listHref: string
  onClose: (path: VaultPath) => void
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
export function NoteTabs({ workspace, current, noteHref, listHref, onClose }: NoteTabsProps) {
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const list = useRef<HTMLDivElement>(null)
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
  const tabs = snapshot.tabs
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
      <div
        ref={list}
        className="note-tabs"
        role="tablist"
        aria-label={text.label}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(DRAG_TYPE) || dropIndex.current === null) return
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
          workspace.move(moved, from !== -1 && from < at ? at - 1 : at)
          setDragging(null)
          showDrop(null)
        }}
      >
        {tabs.map((path, index) => {
          const selected = path === current
          const focusable = selected || (current === null && index === 0)
          const title = noteTitle(path)
          return (
            <div
              key={path}
              className="note-tab"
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
                id={tabId(index)}
                aria-controls={selected ? NOTE_PANEL_ID : undefined}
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
              <button
                type="button"
                className="note-tab-close"
                aria-label={text.close(title)}
                tabIndex={-1}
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
    </div>
  )
}
