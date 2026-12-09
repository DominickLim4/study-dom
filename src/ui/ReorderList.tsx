import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { IconButton } from './IconButton'
import { reducedMotion } from './motion'
import { uiStrings } from './strings'
import './reorder-list.css'

const text = uiStrings.reorder

/** A row sliding to its new place: --duration-panel on --ease-out (tokens.css). */
const MOVE_MS = 200
const MOVE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * Rows that changed places slide from where they were to where they are (transform only), so the
 * eye follows the row that moved and the one it passed. Only when the order changed, never under
 * reduced motion. Positions are read from the layout (offsetTop), which a running slide does not
 * change, so a quick second move starts from the right place.
 */
function useMoveMotion(list: RefObject<HTMLOListElement | null>, keys: readonly string[]) {
  const last = useRef<{ order: string; tops: Map<string, number> } | null>(null)
  const order = JSON.stringify(keys)
  useLayoutEffect(() => {
    const element = list.current
    if (element === null) return
    const rows = [...element.children].filter(
      (row): row is HTMLElement => row instanceof HTMLElement,
    )
    const tops = new Map<string, number>()
    rows.forEach((row, at) => {
      const key = keys[at]
      if (key !== undefined) tops.set(key, row.offsetTop)
    })
    const before = last.current
    last.current = { order, tops }
    if (before === null || before.order === order || reducedMotion()) return
    rows.forEach((row, at) => {
      const key = keys[at]
      const from = key === undefined ? undefined : before.tops.get(key)
      const to = key === undefined ? undefined : tops.get(key)
      if (from === undefined || to === undefined || typeof row.animate !== 'function') return
      const delta = from - to
      if (Math.abs(delta) < 1) return
      row.animate([{ transform: `translateY(${String(delta)}px)` }, { transform: 'none' }], {
        duration: MOVE_MS,
        easing: MOVE_EASING,
      })
    })
  }, [list, keys, order])
}

export interface ReorderListProps<T> {
  /** The list's accessible name. */
  label: string
  items: readonly T[]
  itemKey: (item: T) => string
  /** The item's name in button names and announcements. */
  itemName: (item: T) => string
  renderItem: (item: T, index: number) => ReactNode
  onMove: (from: number, to: number) => void
  onRemove?: (index: number) => void
  /** Overrides the remove button's name ('Remover …'). */
  removeLabel?: (name: string) => string
  /** Show the sentence on how to move rows (once per screen is enough). */
  showHint?: boolean
  className?: string
  /** A kind per row, written as `data-kind` for the list's own styles (a divider row, say). */
  rowKind?: (item: T) => string | undefined
  /** What is said after a move, instead of "<name> agora é 3 de 9." (indexes before the move). */
  movedMessage?: (from: number, to: number) => string
}

/**
 * A list put in order by hand: drag a row by its handle, or focus the handle and press ↑ / ↓, or
 * use the move buttons (also on touch screens). Each move is announced; the handle keeps the
 * focus as the row moves.
 */
export function ReorderList<T>({
  label,
  items,
  itemKey,
  itemName,
  renderItem,
  onMove,
  onRemove,
  removeLabel = text.remove,
  showHint = true,
  className,
  rowKind,
  movedMessage,
}: ReorderListProps<T>) {
  const id = useId()
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const [dragging, setDragging] = useState<number | null>(null)
  // The row being dragged, read by the drop handler. A ref, not the state: a fast release can
  // bring the drop before React has rendered what the last dragover set.
  const draggingRef = useRef<number | null>(null)
  // Where the row would land: 0 is before the first row, items.length after the last.
  const [slot, setSlot] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const focusAfter = useRef<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  useMoveMotion(listRef, items.map(itemKey))

  useEffect(() => {
    const key = focusAfter.current
    if (key === null) return
    focusAfter.current = null
    handles.current.get(key)?.focus()
  })

  const move = (from: number, to: number, keepFocus: boolean) => {
    const item = items[from]
    if (item === undefined || to < 0 || to >= items.length || to === from) return
    if (keepFocus) focusAfter.current = itemKey(item)
    const said = movedMessage?.(from, to) ?? text.moved(itemName(item), to + 1, items.length)
    onMove(from, to)
    setMessage(said)
  }

  const onHandleKey = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(index, index - 1, true)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(index, index + 1, true)
    }
  }

  /**
   * The slot under the pointer, from this list's own rows (not nested lists' rows): before the
   * first row whose middle is below the pointer. Taken from the event itself, so it also works in
   * the gaps between rows and does not depend on what has rendered since the last dragover.
   */
  const slotAt = (list: HTMLElement, clientY: number): number => {
    const rows = [...list.children]
    const below = rows.findIndex((row) => {
      const box = row.getBoundingClientRect()
      return clientY < box.top + box.height / 2
    })
    return below === -1 ? rows.length : below
  }

  const endDrag = () => {
    draggingRef.current = null
    setDragging(null)
    setSlot(null)
  }

  const onListDragOver = (event: DragEvent<HTMLOListElement>) => {
    if (draggingRef.current === null) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const next = slotAt(event.currentTarget, event.clientY)
    if (next !== slot) setSlot(next)
  }

  const onListDrop = (event: DragEvent<HTMLOListElement>) => {
    const from = draggingRef.current
    if (from === null) return
    event.preventDefault()
    let to = slotAt(event.currentTarget, event.clientY)
    if (to > from) to -= 1
    move(from, to, false)
    endDrag()
  }

  const dropSide = (index: number): 'before' | 'after' | undefined => {
    if (slot === index) return 'before'
    if (slot === items.length && index === items.length - 1) return 'after'
    return undefined
  }

  return (
    <>
      <p id={`${id}-hint`} className={showHint ? 'ui-reorder-hint' : 'ui-visually-hidden'}>
        {text.hint}
      </p>
      <ol
        ref={listRef}
        className={['ui-reorder', className].filter(Boolean).join(' ')}
        aria-label={label}
        onDragOver={onListDragOver}
        onDrop={onListDrop}
      >
        {items.map((item, index) => {
          const key = itemKey(item)
          const name = itemName(item)
          return (
            <li
              key={key}
              className="ui-reorder-row"
              data-kind={rowKind?.(item)}
              data-dragging={dragging === index || undefined}
              data-drop={dropSide(index)}
            >
              <button
                ref={(element) => {
                  if (element === null) handles.current.delete(key)
                  else handles.current.set(key, element)
                }}
                type="button"
                className="ui-reorder-handle"
                aria-label={text.handle(name, index + 1, items.length)}
                aria-describedby={`${id}-hint`}
                draggable
                onDragStart={(event) => {
                  event.stopPropagation()
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', name)
                  const row = event.currentTarget.parentElement
                  if (row !== null) event.dataTransfer.setDragImage(row, 16, 16)
                  draggingRef.current = index
                  setDragging(index)
                }}
                onDragEnd={(event) => {
                  event.stopPropagation()
                  endDrag()
                }}
                onKeyDown={(event) => {
                  onHandleKey(event, index)
                }}
              >
                <GripVertical aria-hidden="true" />
              </button>
              <div className="ui-reorder-content">{renderItem(item, index)}</div>
              <div className="ui-reorder-actions">
                <IconButton
                  label={text.up(name)}
                  icon={<ArrowUp />}
                  disabled={index === 0}
                  onClick={() => {
                    move(index, index - 1, false)
                  }}
                />
                <IconButton
                  label={text.down(name)}
                  icon={<ArrowDown />}
                  disabled={index === items.length - 1}
                  onClick={() => {
                    move(index, index + 1, false)
                  }}
                />
                {onRemove === undefined ? null : (
                  <IconButton
                    label={removeLabel(name)}
                    icon={<X />}
                    onClick={() => {
                      onRemove(index)
                      setMessage(text.removed(name))
                    }}
                  />
                )}
              </div>
            </li>
          )
        })}
      </ol>
      <p className="ui-visually-hidden" aria-live="polite">
        {message}
      </p>
    </>
  )
}
