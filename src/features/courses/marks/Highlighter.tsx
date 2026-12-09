import { Check, Highlighter as HighlighterIcon, MessageSquare, Trash2, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import type { VaultPath } from '@/platform/types'
import { Button, IconButton, Popover, PopoverContent, PopoverTrigger } from '@/ui'
import { MARK_COLORS, MARK_LIMITS, type MarkColor } from '@/vault'
import type { CoursesServices, LessonMarksCommands } from '@/features/courses/services'
import { useFloatingAt, type Anchor } from './floating'
import { marksStrings as words } from './strings'
import {
  useLessonMarks,
  type AnnotationEvent,
  type LessonAnnotations,
  type LessonSelection,
  type ShownMark,
} from './useLessonMarks'
import './marks.css'

// The highlighter of a lesson in read mode: a small toolbar at a selection (five colours and
// "Comentar"), a balloon with a mark's comment while the pointer or the keyboard is on it, a card
// to change or remove a mark, and the list of the lesson's marks (with those "sem lugar"). The
// lesson's text is the notes reader's; this only hands it what to draw (LessonAnnotations).

/** The text the toolbar acts on: what was selected when it showed. */
interface Target {
  start: number
  end: number
  anchor: Anchor
  keyboard: boolean
}

/** A mark the pointer or the keyboard is on, or that was opened. */
interface Pointed {
  key: string
  element: HTMLElement
  via: AnnotationEvent['via']
}

const PEEK_LEAVE_MS = 260

/** Where a mark is on the screen: the element given while it is there, else its first run. */
function markAnchor(root: RefObject<HTMLElement | null>, pointed: Pointed): Anchor {
  return () => {
    const element = pointed.element.isConnected
      ? pointed.element
      : (root.current?.querySelector<HTMLElement>(
          `[data-mark-handle="${CSS.escape(pointed.key)}"], mark[data-marks~="${CSS.escape(pointed.key)}"]`,
        ) ?? null)
    if (element === null) return null
    const box = element.getBoundingClientRect()
    return box.width === 0 && box.height === 0 ? null : box
  }
}

function handleOf(root: RefObject<HTMLElement | null>, key: string): HTMLElement | null {
  return root.current?.querySelector<HTMLElement>(`[data-mark-handle="${CSS.escape(key)}"]`) ?? null
}

/** A short piece of a passage, for the list. */
function excerpt(text: string, limit = 120): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`
}

export interface Highlighter {
  /** For the reader (renderLesson); undefined for a lesson that cannot carry marks. */
  annotations: LessonAnnotations | undefined
  /** The toolbar, balloon and card, drawn over the page. */
  layer: ReactNode
  /** "Marcas (N)", for the lesson's head. */
  list: ReactNode
}

export function useHighlighter({
  lesson,
  course,
  path,
  services,
  root,
}: {
  /** The lesson's and the course's ids; without both, no marks (the reader draws none). */
  lesson: string | null
  course: string | null
  path: VaultPath
  services: CoursesServices
  /** The element around the lesson's text. */
  root: RefObject<HTMLElement | null>
}): Highlighter {
  const [spoken, setSpoken] = useState('')
  const say = useCallback((message: string) => {
    setSpoken('')
    requestAnimationFrame(() => {
      setSpoken(message)
    })
  }, [])
  const marks = useLessonMarks({ lesson, course, path, services, say })

  const [target, setTarget] = useState<Target | null>(null)
  const [composing, setComposing] = useState(false)
  const [peek, setPeek] = useState<Pointed | null>(null)
  const [card, setCard] = useState<Pointed | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const peekRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const leaveTimer = useRef(0)
  /** What had the keyboard before Alt+F10 took it to the toolbar. */
  const returnFocus = useRef<HTMLElement | null>(null)
  const latestTarget = useRef<Target | null>(null)
  const composingRef = useRef(false)
  useLayoutEffect(() => {
    latestTarget.current = target
    composingRef.current = composing
  })

  const closePeek = useCallback(() => {
    window.clearTimeout(leaveTimer.current)
    setPeek((current) => {
      current?.element.removeAttribute('aria-describedby')
      return null
    })
  }, [])

  const closeToolbar = useCallback(() => {
    setTarget(null)
    setComposing(false)
  }, [])

  const inToolbar = () => toolbarRef.current?.contains(document.activeElement) === true

  const onSelection = useCallback(
    (selection: LessonSelection | null) => {
      if (selection !== null) {
        setTarget({
          start: selection.start,
          end: selection.end,
          anchor: selection.rect,
          keyboard: selection.keyboard,
        })
        setComposing(false)
        setCard(null)
        closePeek()
        return
      }
      // The keyboard went to the toolbar (or its comment box): what it acts on stays.
      if (inToolbar() || composingRef.current) return
      setTarget(null)
    },
    [closePeek],
  )

  const onAnnotation = useCallback(
    (event: AnnotationEvent) => {
      const mark = marks.byId.get(event.key)
      if (event.kind === 'activate') {
        closePeek()
        closeToolbar()
        setCard({ key: event.key, element: event.element, via: event.via })
        return
      }
      if (event.kind === 'leave') {
        window.clearTimeout(leaveTimer.current)
        leaveTimer.current = window.setTimeout(
          closePeek,
          event.via === 'keyboard' ? 0 : PEEK_LEAVE_MS,
        )
        return
      }
      // A balloon only for a mark with a comment, and not over its own open card.
      if (mark?.comment == null || card?.key === event.key) return
      window.clearTimeout(leaveTimer.current)
      setPeek({ key: event.key, element: event.element, via: event.via })
    },
    [card?.key, closePeek, closeToolbar, marks.byId],
  )

  const annotations = useMemo<LessonAnnotations>(
    () => ({
      runs: marks.runs,
      handles: marks.handles,
      onText: marks.onText,
      onSelection,
      onAnnotation,
    }),
    [marks.handles, marks.onText, marks.runs, onAnnotation, onSelection],
  )

  // ---- acting on a selection -----------------------------------------------------------------

  const around = target === null ? null : marks.markAround(target.start, target.end)

  /**
   * The marked selection is let go as the person acts, before the mark is written: whatever is
   * selected after that is theirs, and the write ending does not take it away.
   */
  const letGo = () => {
    window.getSelection()?.removeAllRanges()
  }

  const finish = useCallback(
    (on: Target, id: string | null, keyboard: boolean) => {
      // Writing the mark takes a moment: a passage selected meanwhile is the person's next one,
      // and keeps its toolbar and the keyboard. (The marked selection was let go on acting.)
      const now = latestTarget.current
      if (now !== null && (now.start !== on.start || now.end !== on.end)) return
      closeToolbar()
      if (id === null) return
      if (keyboard) {
        // The keyboard goes to the new mark's handle once it is drawn.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (latestTarget.current === null) handleOf(root, id)?.focus()
          })
        })
      }
    },
    [closeToolbar, root],
  )

  const markTarget = useCallback(
    async (color: MarkColor, chosen?: Target | null) => {
      const on = chosen ?? latestTarget.current
      if (on === null) return false
      const keyboard = inToolbar() || on.keyboard
      letGo()
      const existing = marks.markAround(on.start, on.end)
      if (existing !== null) {
        if (existing.shade !== color) await marks.change({ mark: existing.id, color })
        say(words.markName(color))
        finish(on, existing.id, keyboard)
        return true
      }
      const id = await marks.create(on.start, on.end, color)
      if (id !== null) say(words.markName(color))
      finish(on, id, keyboard)
      return id !== null
    },
    [finish, marks, say],
  )

  const saveComment = useCallback(
    async (comment: string) => {
      const on = latestTarget.current
      if (on === null) return
      // The comment box had the keyboard: it goes to the mark's handle (the box is gone).
      const keyboard = true
      letGo()
      const existing = marks.markAround(on.start, on.end)
      const value = comment.trim()
      if (existing !== null) {
        if (value !== (existing.comment ?? '')) {
          await marks.change({ mark: existing.id, comment: value === '' ? null : value })
        }
        finish(on, existing.id, keyboard)
        return
      }
      const id = await marks.create(on.start, on.end, MARK_COLORS[0], value)
      finish(on, id, keyboard)
    },
    [finish, marks],
  )

  // A card closes on a click elsewhere (not on the mark it belongs to, which reopens it).
  useEffect(() => {
    if (card === null) return
    const onDown = (event: PointerEvent) => {
      const node = event.target instanceof Node ? event.target : null
      if (node !== null && cardRef.current?.contains(node) === true) return
      setCard(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [card])

  // A mark that is gone (removed here or on another computer) takes its balloon and card with it.
  if (card !== null && !marks.byId.has(card.key)) setCard(null)
  if (peek !== null && marks.byId.get(peek.key)?.comment == null) setPeek(null)

  const closeCard = useCallback(
    (focusHandle: boolean) => {
      const key = card?.key
      setCard(null)
      if (focusHandle && key !== undefined) {
        requestAnimationFrame(() => {
          handleOf(root, key)?.focus()
        })
      }
    },
    [card?.key, root],
  )

  // Alt+F10 takes the keyboard to the toolbar; Escape closes a balloon or the toolbar.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.key === 'F10' && latestTarget.current !== null) {
        const first = toolbarRef.current?.querySelector<HTMLElement>('[data-roving="0"]')
        if (first === undefined || first === null) return
        event.preventDefault()
        if (!inToolbar()) {
          returnFocus.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null
        }
        first.focus()
        return
      }
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (peek !== null) {
        event.preventDefault()
        closePeek()
        return
      }
      // A card whose keyboard was lost (a box that closed under it) still closes with Escape.
      if (card !== null && !cardRef.current?.contains(document.activeElement)) {
        event.preventDefault()
        closeCard(true)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
    }
  }, [card, closeCard, closePeek, peek])

  const removeMark = useCallback(
    async (mark: ShownMark) => {
      const done = await marks.change({ mark: mark.id, removed: true })
      if (!done) return
      services.announce(words.removed, 'positive', {
        action: {
          label: words.undo,
          run: () => {
            void marks.change({ mark: mark.id, removed: false })
          },
        },
      })
    },
    [marks, services],
  )

  // ---- the palette ---------------------------------------------------------------------------

  const commandsRef = useRef<LessonMarksCommands | null>(null)
  useLayoutEffect(() => {
    commandsRef.current = {
      hasSelection: () => latestTarget.current !== null,
      markSelection: () => {
        if (latestTarget.current === null) {
          services.announce(words.nothingSelected, 'negative')
          return false
        }
        void markTarget(MARK_COLORS[0], { ...latestTarget.current, keyboard: true })
        return true
      },
      commentSelection: () => {
        if (latestTarget.current === null) {
          services.announce(words.nothingSelected, 'negative')
          return false
        }
        setComposing(true)
        return true
      },
      showList: () => {
        if (marks.placed.length + marks.orphans.length === 0) services.announce(words.listEmpty)
        else setListOpen(true)
      },
    }
  })
  const carries = lesson !== null && course !== null
  useEffect(() => {
    if (!carries) return
    services.lessonMarks.set(path, {
      hasSelection: () => commandsRef.current?.hasSelection() ?? false,
      markSelection: () => commandsRef.current?.markSelection() ?? false,
      commentSelection: () => commandsRef.current?.commentSelection() ?? false,
      showList: () => commandsRef.current?.showList(),
    })
    return () => {
      services.lessonMarks.set(path, null)
    }
  }, [carries, path, services.lessonMarks])

  // ---- drawing -------------------------------------------------------------------------------

  const toolbarShown = target !== null || composing
  useFloatingAt(toolbarRef, toolbarShown ? (target?.anchor ?? null) : null, root, 'top')
  const peekMark = peek === null ? null : (marks.byId.get(peek.key) ?? null)
  const peekAnchor = useMemo(() => (peek === null ? null : markAnchor(root, peek)), [peek, root])
  useFloatingAt(peekRef, peekMark === null ? null : peekAnchor, root, 'top')
  const cardMark = card === null ? null : (marks.byId.get(card.key) ?? null)
  const cardAnchor = useMemo(() => (card === null ? null : markAnchor(root, card)), [card, root])
  useFloatingAt(cardRef, cardMark === null ? null : cardAnchor, root, 'top')

  const peekId = useId()
  useEffect(() => {
    if (peek?.via === 'keyboard' && peekMark !== null) {
      peek.element.setAttribute('aria-describedby', peekId)
    }
  }, [peek, peekId, peekMark])

  const layer = createPortal(
    <>
      {toolbarShown ? (
        <SelectionToolbar
          ref={toolbarRef}
          current={around?.shade ?? null}
          comment={around?.comment ?? null}
          composing={composing}
          keyboard={target?.keyboard === true}
          saveHint={services.runShortcut.label}
          onColor={(color) => {
            void markTarget(color)
          }}
          onCompose={() => {
            setComposing(true)
          }}
          onSave={(comment) => {
            void saveComment(comment)
          }}
          onClose={() => {
            const back = returnFocus.current
            returnFocus.current = null
            closeToolbar()
            if (back?.isConnected === true) back.focus({ preventScroll: true })
          }}
        />
      ) : null}
      {peekMark?.comment != null && peek !== null ? (
        <div
          ref={peekRef}
          id={peekId}
          role="tooltip"
          className="mk-peek"
          data-color={peekMark.shade}
          onPointerEnter={() => {
            window.clearTimeout(leaveTimer.current)
          }}
          onPointerLeave={() => {
            leaveTimer.current = window.setTimeout(closePeek, PEEK_LEAVE_MS)
          }}
        >
          <MessageSquare aria-hidden="true" className="mk-peek-icon" />
          <p className="mk-peek-text">{peekMark.comment}</p>
        </div>
      ) : null}
      {cardMark !== null && card !== null ? (
        <MarkCard
          ref={cardRef}
          key={cardMark.id}
          mark={cardMark}
          saveHint={services.runShortcut.label}
          onColor={(color) => {
            if (color !== cardMark.shade) void marks.change({ mark: cardMark.id, color })
          }}
          onComment={(comment) => {
            const value = comment.trim()
            if (value === (cardMark.comment ?? '')) return
            void marks.change({ mark: cardMark.id, comment: value === '' ? null : value })
          }}
          onDeleteComment={() => {
            void marks.change({ mark: cardMark.id, comment: null }).then((done) => {
              if (done) say(words.commentDeleted)
            })
          }}
          onRemove={() => {
            closeCard(false)
            void removeMark(cardMark)
          }}
          onClose={closeCard}
        />
      ) : null}
      <p className="ui-visually-hidden" aria-live="polite">
        {spoken}
      </p>
    </>,
    document.body,
  )

  const count = marks.placed.length + marks.orphans.length
  const list =
    count === 0 ? null : (
      <MarksList
        open={listOpen}
        onOpenChange={setListOpen}
        count={count}
        placed={marks.placed}
        orphans={marks.orphans}
        onGo={(mark) => {
          setListOpen(false)
          requestAnimationFrame(() => {
            const handle = handleOf(root, mark.id)
            handle?.scrollIntoView({ block: 'center' })
            handle?.focus({ preventScroll: true })
          })
        }}
        onRemove={(mark) => {
          void removeMark(mark)
        }}
      />
    )

  return carries
    ? { annotations, layer, list }
    : { annotations: undefined, layer: null, list: null }
}

// ---- the toolbar -----------------------------------------------------------------------------

/** Arrow keys, Home and End move between a group's buttons (one Tab stop for the group). */
function roving(event: ReactKeyboardEvent<HTMLElement>) {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-roving]')]
  const index = buttons.indexOf(document.activeElement as HTMLElement)
  if (index < 0) return
  let next: number
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % buttons.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
    next = (index - 1 + buttons.length) % buttons.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = buttons.length - 1
  else return
  event.preventDefault()
  buttons[next]?.focus()
}

function Swatch({
  color,
  label,
  pressed,
  index,
  onPick,
}: {
  color: MarkColor
  label: string
  pressed: boolean | undefined
  index: number
  onPick: () => void
}) {
  return (
    <button
      type="button"
      className="mk-swatch"
      data-color={color}
      data-roving={String(index)}
      tabIndex={index === 0 ? 0 : -1}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // The selection stays while the pointer presses a colour.
      onMouseDown={(event) => {
        event.preventDefault()
      }}
      onClick={onPick}
    >
      {pressed === true ? <Check aria-hidden="true" /> : null}
    </button>
  )
}

function CommentBox({
  initial,
  saveHint,
  onSave,
  onCancel,
}: {
  initial: string
  saveHint: string
  onSave: (comment: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const id = useId()
  return (
    <form
      className="mk-compose"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(value)
      }}
    >
      <label className="mk-compose-label" htmlFor={id}>
        {words.commentLabel}
      </label>
      <textarea
        id={id}
        name="mark-comment"
        autoComplete="off"
        className="mk-compose-field"
        value={value}
        maxLength={MARK_LIMITS.comment}
        rows={3}
        placeholder={words.commentPlaceholder}
        autoFocus
        onChange={(event) => {
          setValue(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            onSave(value)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
        }}
      />
      <div className="mk-compose-actions">
        <span className="mk-compose-hint">{words.saveHint(saveHint)}</span>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {words.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit">
          {words.save}
        </Button>
      </div>
    </form>
  )
}

function SelectionToolbar({
  ref,
  current,
  comment,
  composing,
  keyboard,
  saveHint,
  onColor,
  onCompose,
  onSave,
  onClose,
}: {
  ref: RefObject<HTMLDivElement | null>
  /** The colour of the mark the selection is inside, if it is inside one. */
  current: MarkColor | null
  comment: string | null
  composing: boolean
  /** The selection was made with the keyboard: say how to reach the toolbar. */
  keyboard: boolean
  saveHint: string
  onColor: (color: MarkColor) => void
  onCompose: () => void
  onSave: (comment: string) => void
  onClose: () => void
}) {
  return (
    <div
      ref={ref}
      className="mk-float mk-toolbar"
      data-composing={composing ? '' : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
    >
      {composing ? (
        <CommentBox
          initial={comment ?? ''}
          saveHint={saveHint}
          onSave={onSave}
          onCancel={onClose}
        />
      ) : (
        <div
          role="toolbar"
          aria-label={words.toolbar}
          aria-orientation="horizontal"
          className="mk-toolbar-row"
          onKeyDown={roving}
        >
          {MARK_COLORS.map((color, index) => (
            <Swatch
              key={color}
              color={color}
              index={index}
              label={words.markIn[color]}
              pressed={current === null ? undefined : current === color}
              onPick={() => {
                onColor(color)
              }}
            />
          ))}
          <span className="mk-toolbar-rule" aria-hidden="true" />
          <button
            type="button"
            className="mk-toolbar-comment"
            data-roving={String(MARK_COLORS.length)}
            tabIndex={-1}
            onMouseDown={(event) => {
              event.preventDefault()
            }}
            onClick={onCompose}
          >
            <MessageSquare aria-hidden="true" />
            <span>{comment === null ? words.comment : words.editComment}</span>
          </button>
        </div>
      )}
      {keyboard && !composing ? <p className="mk-toolbar-hint">{words.toolbarHint}</p> : null}
    </div>
  )
}

// ---- a mark's card ---------------------------------------------------------------------------

function MarkCard({
  ref,
  mark,
  saveHint,
  onColor,
  onComment,
  onDeleteComment,
  onRemove,
  onClose,
}: {
  ref: RefObject<HTMLDivElement | null>
  mark: ShownMark
  saveHint: string
  onColor: (color: MarkColor) => void
  onComment: (comment: string) => void
  onDeleteComment: () => void
  onRemove: () => void
  onClose: (focusHandle: boolean) => void
}) {
  const [editing, setEditing] = useState(false)
  const titleId = useId()
  /** The comment box closed under the keyboard: it goes back to the card's first button. */
  const backIn = () => {
    requestAnimationFrame(() => {
      ref.current?.querySelector<HTMLElement>('.mk-card-actions button')?.focus()
    })
  }
  // The keyboard goes into the card when it opens.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-roving="0"]')?.focus({ preventScroll: true })
  }, [ref])
  return (
    <div
      ref={ref}
      className="mk-float mk-card"
      role="dialog"
      aria-labelledby={titleId}
      data-color={mark.shade}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onClose(true)
        }
      }}
    >
      <div className="mk-card-head">
        <span className="mk-card-dot" data-color={mark.shade} aria-hidden="true" />
        <h2 id={titleId} className="mk-card-title">
          {words.markName(mark.shade)}
        </h2>
        <IconButton
          label={words.close}
          icon={<X />}
          ground="frame"
          onClick={() => {
            onClose(true)
          }}
        />
      </div>
      {editing ? (
        <CommentBox
          initial={mark.comment ?? ''}
          saveHint={saveHint}
          onSave={(value) => {
            onComment(value)
            setEditing(false)
            backIn()
          }}
          onCancel={() => {
            setEditing(false)
            backIn()
          }}
        />
      ) : (
        <p className="mk-card-comment" data-empty={mark.comment === null ? '' : undefined}>
          {mark.comment ?? words.noComment}
        </p>
      )}
      <div role="group" aria-label={words.colors} className="mk-card-colors" onKeyDown={roving}>
        {MARK_COLORS.map((color, index) => (
          <Swatch
            key={color}
            color={color}
            index={index}
            label={words.swatch[color]}
            pressed={mark.shade === color}
            onPick={() => {
              onColor(color)
            }}
          />
        ))}
      </div>
      {editing ? null : (
        <div className="mk-card-actions">
          <Button
            size="sm"
            icon={<MessageSquare />}
            onClick={() => {
              setEditing(true)
            }}
          >
            {mark.comment === null ? words.comment : words.editComment}
          </Button>
          {mark.comment === null ? null : (
            <Button size="sm" variant="ghost" onClick={onDeleteComment}>
              {words.deleteComment}
            </Button>
          )}
          <Button size="sm" variant="danger" icon={<Trash2 />} onClick={onRemove}>
            {words.remove}
          </Button>
        </div>
      )}
    </div>
  )
}

// ---- the list --------------------------------------------------------------------------------

function MarksList({
  open,
  onOpenChange,
  count,
  placed,
  orphans,
  onGo,
  onRemove,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  placed: readonly ShownMark[]
  orphans: readonly ShownMark[]
  onGo: (mark: ShownMark) => void
  onRemove: (mark: ShownMark) => void
}) {
  const orphansId = useId()
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" icon={<HighlighterIcon />} className="mk-list-button">
          {words.list(count)}
        </Button>
      </PopoverTrigger>
      <PopoverContent label={words.listLabel} align="start" className="mk-list">
        {placed.length === 0 ? null : (
          <ol className="mk-list-items">
            {placed.map((mark) => (
              <li key={mark.id}>
                <button
                  type="button"
                  className="mk-list-item"
                  onClick={() => {
                    onGo(mark)
                  }}
                >
                  <span className="mk-card-dot" data-color={mark.shade} aria-hidden="true" />
                  <span className="mk-list-text">
                    <span className="ui-visually-hidden">{`${words.markName(mark.shade)}: `}</span>
                    <span className="mk-list-quote">{excerpt(mark.anchor.exact)}</span>
                    {mark.comment === null ? null : (
                      <span className="mk-list-comment">
                        <MessageSquare aria-hidden="true" />
                        {excerpt(mark.comment, 160)}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {orphans.length === 0 ? null : (
          <section className="mk-orphans" aria-labelledby={orphansId}>
            <h3 id={orphansId} className="mk-orphans-title">
              {words.orphans}
            </h3>
            <p className="mk-orphans-hint">{words.orphansHint}</p>
            <ul className="mk-list-items">
              {orphans.map((mark) => (
                <li key={mark.id} className="mk-orphan">
                  <span className="mk-card-dot" data-color={mark.shade} aria-hidden="true" />
                  <span className="mk-list-text">
                    <span className="ui-visually-hidden">{`${words.markName(mark.shade)}: `}</span>
                    <span className="mk-list-quote">{excerpt(mark.anchor.exact)}</span>
                    {mark.comment === null ? null : (
                      <span className="mk-list-comment">
                        <MessageSquare aria-hidden="true" />
                        {excerpt(mark.comment, 160)}
                      </span>
                    )}
                  </span>
                  <IconButton
                    label={words.remove}
                    icon={<Trash2 />}
                    ground="frame"
                    onClick={() => {
                      onRemove(mark)
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </PopoverContent>
    </Popover>
  )
}
