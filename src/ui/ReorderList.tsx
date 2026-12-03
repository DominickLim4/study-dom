import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { IconButton } from './IconButton'
import { uiStrings } from './strings'
import './reorder-list.css'

const text = uiStrings.reorder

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
}: ReorderListProps<T>) {
  const id = useId()
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const [dragging, setDragging] = useState<number | null>(null)
  const [drop, setDrop] = useState<{ index: number; side: 'before' | 'after' } | null>(null)
  const [message, setMessage] = useState('')
  const focusAfter = useRef<string | null>(null)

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
    onMove(from, to)
    setMessage(text.moved(itemName(item), to + 1, items.length))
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

  const dropIndex = (
    event: DragEvent<HTMLElement>,
    index: number,
  ): { index: number; side: 'before' | 'after' } => {
    const box = event.currentTarget.getBoundingClientRect()
    return { index, side: event.clientY < box.top + box.height / 2 ? 'before' : 'after' }
  }

  const finishDrop = () => {
    if (dragging !== null && drop !== null) {
      let to = drop.side === 'before' ? drop.index : drop.index + 1
      if (to > dragging) to -= 1
      move(dragging, to, false)
    }
    setDragging(null)
    setDrop(null)
  }

  return (
    <>
      <p id={`${id}-hint`} className={showHint ? 'ui-reorder-hint' : 'ui-visually-hidden'}>
        {text.hint}
      </p>
      <ol className={['ui-reorder', className].filter(Boolean).join(' ')} aria-label={label}>
        {items.map((item, index) => {
          const key = itemKey(item)
          const name = itemName(item)
          return (
            <li
              key={key}
              className="ui-reorder-row"
              data-dragging={dragging === index || undefined}
              data-drop={drop?.index === index ? drop.side : undefined}
              onDragOver={(event) => {
                if (dragging === null) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const next = dropIndex(event, index)
                if (next.index !== drop?.index || next.side !== drop.side) setDrop(next)
              }}
              onDrop={(event) => {
                event.preventDefault()
                finishDrop()
              }}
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
                  setDragging(index)
                }}
                onDragEnd={(event) => {
                  event.stopPropagation()
                  setDragging(null)
                  setDrop(null)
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
