import type { Editor } from '@tiptap/core'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react'

export interface SuggestionOption {
  key: string
  title: string
  hint?: string
  icon?: ReactNode
}

export interface SuggestionListProps {
  editor: Editor
  /** The listbox id; the editor points to it while the list is open. */
  id: string
  label: string
  options: readonly SuggestionOption[]
  /** Said in the list when there is nothing to choose. */
  empty: string
  onChoose: (index: number) => void
}

export interface SuggestionListHandle {
  /** Handles a key typed in the editor while the list is open; true when it was used. */
  onKeyDown: (event: KeyboardEvent) => boolean
}

const COMBOBOX_ATTRIBUTES = [
  'aria-expanded',
  'aria-controls',
  'aria-activedescendant',
  'aria-autocomplete',
  'aria-haspopup',
]

/**
 * The list under the cursor for `/` and `[[`. Focus stays in the editor, which points to the
 * active option (aria-activedescendant), as a combobox does: arrows move, Enter or Tab chooses,
 * Escape closes.
 */
export const SuggestionList = forwardRef<SuggestionListHandle, SuggestionListProps>(
  function SuggestionList({ editor, id, label, options, empty, onChoose }, ref) {
    const [active, setActive] = useState(0)
    const [seen, setSeen] = useState(options)
    const list = useRef<HTMLDivElement>(null)
    // A new set of options starts at the first one.
    if (seen !== options) {
      setSeen(options)
      setActive(0)
    }
    const current = Math.min(active, Math.max(0, options.length - 1))
    const optionId = (index: number) => `${id}-option-${String(index)}`

    useImperativeHandle(
      ref,
      () => ({
        onKeyDown(event) {
          if (event.key === 'ArrowDown') {
            setActive((current + 1) % Math.max(1, options.length))
            return true
          }
          if (event.key === 'ArrowUp') {
            setActive((current - 1 + options.length) % Math.max(1, options.length))
            return true
          }
          if (event.key === 'Home' && options.length > 0) {
            setActive(0)
            return true
          }
          if (event.key === 'End' && options.length > 0) {
            setActive(options.length - 1)
            return true
          }
          if ((event.key === 'Enter' || event.key === 'Tab') && options.length > 0) {
            onChoose(current)
            return true
          }
          return false
        },
      }),
      [current, onChoose, options.length],
    )

    useEffect(() => {
      const dom = editor.view.dom
      dom.setAttribute('aria-expanded', 'true')
      dom.setAttribute('aria-controls', id)
      dom.setAttribute('aria-autocomplete', 'list')
      dom.setAttribute('aria-haspopup', 'listbox')
      return () => {
        for (const name of COMBOBOX_ATTRIBUTES) dom.removeAttribute(name)
      }
    }, [editor, id])

    useEffect(() => {
      const dom = editor.view.dom
      if (options.length === 0) dom.removeAttribute('aria-activedescendant')
      else dom.setAttribute('aria-activedescendant', optionId(current))
      // Scrolls the list only; scrollIntoView would also move the page under it.
      const box = list.current
      const option = box?.querySelector<HTMLElement>(`#${CSS.escape(optionId(current))}`)
      if (box && option) {
        const top = option.offsetTop
        const bottom = top + option.offsetHeight
        if (top < box.scrollTop) box.scrollTop = top
        else if (bottom > box.scrollTop + box.clientHeight)
          box.scrollTop = bottom - box.clientHeight
      }
    })

    return (
      <div ref={list} className="note-suggest" role="listbox" id={id} aria-label={label}>
        {options.length === 0 ? (
          <p className="note-suggest-empty">{empty}</p>
        ) : (
          options.map((option, index) => (
            <div
              key={option.key}
              id={optionId(index)}
              role="option"
              aria-selected={index === current}
              className="note-suggest-option"
              onMouseDown={(event) => {
                // Keeps the cursor in the editor.
                event.preventDefault()
              }}
              onMouseEnter={() => {
                setActive(index)
              }}
              onClick={() => {
                onChoose(index)
              }}
            >
              {option.icon === undefined ? null : (
                <span className="note-suggest-icon" aria-hidden="true">
                  {option.icon}
                </span>
              )}
              <span className="note-suggest-text">
                <span className="note-suggest-title">{option.title}</span>
                {option.hint === undefined ? null : (
                  <span className="note-suggest-hint">{option.hint}</span>
                )}
              </span>
            </div>
          ))
        )}
      </div>
    )
  },
)
