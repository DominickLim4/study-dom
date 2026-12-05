import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  FolderPlus,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  Button,
  ConfirmDialog,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/ui'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { sameTarget } from '@/features/courses/reader/outline'
import { moduleKey } from '@/features/courses/reader/prefs'
import { dropSlot, endOf, moduleRemoval, stepLesson, stepModule, type DropPlace } from './structure'
import { writerStrings } from './strings'
import type { ModuleRef, StructureControls } from './useStructure'

const text = writerStrings

export interface StructureTopicsProps {
  course: IndexedCourse
  /** The lesson written now (its outline target); null on the course's overview. */
  current: string | null
  structure: StructureControls
  /** Modules folded by the person in this course, by module key (unfolded otherwise). */
  opened: Readonly<Record<string, boolean>> | undefined
  onToggleModule: (title: string, open: boolean) => void
  lessonHref: (target: string) => string
  /** Shows a lesson (in write mode), or beside with the modifier. */
  onOpenLesson: (target: string, beside: boolean) => void
  /** The lesson at `target` was just created here: write it. */
  onCreated: (target: string) => void
  /** The current lesson left the course: show its neighbour (or the overview). */
  onCurrentRemoved: (next: string | null) => void
}

type Adding = { kind: 'lesson'; module: number } | { kind: 'module' } | null
type Dragging = { kind: 'lesson'; target: string } | ({ kind: 'module' } & ModuleRef) | null
type Indicator = { kind: 'lesson'; place: DropPlace } | { kind: 'module'; before: number } | null

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** The module "Nova aula" adds to: the current lesson's, else the last module, else none. */
function defaultModule(course: IndexedCourse, current: string | null): number {
  const lesson =
    current === null ? undefined : course.lessons.find((item) => sameTarget(item.target, current))
  if (lesson !== undefined) return lesson.module
  return course.modules.length - 1
}

/**
 * The course's structure in the topics, in write mode: "Nova aula" and "Novo módulo", renaming in
 * place (Enter saves, Escape cancels), reordering by dragging a lesson's or a module's handle
 * (within and across modules) or with ↑ / ↓ on the handle, "Mover para…", and removing (a lesson
 * to the trash with "Desfazer"; a module after saying where its lessons go). Every operation is
 * the vault's, over the version of the course the screen shows.
 */
export function StructureTopics(props: StructureTopicsProps) {
  const { course, current, structure, opened, onToggleModule } = props
  const [adding, setAdding] = useState<Adding>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Dragging>(null)
  const draggingRef = useRef<Dragging>(null)
  const [indicator, setIndicator] = useState<Indicator>(null)
  // The module whose removal waits for a yes, by its heading as well: the dialog names it.
  const [removing, setRemoving] = useState<ModuleRef | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // After a move by keyboard, the handle that moved keeps the keyboard once the list is redrawn.
  const focusHandle = useRef<string | null>(null)
  const busy = structure.settling
  const hintId = useId()

  useLayoutEffect(() => {
    const key = focusHandle.current
    if (key === null) return
    const handle = root.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(key)}"]`)
    if (handle !== null && handle !== undefined && document.activeElement !== handle) {
      handle.focus()
    }
    // Held until the outline shown is the one after the move (the row may be drawn anew).
    if (!busy) focusHandle.current = null
  })

  const loose = course.lessons.filter((lesson) => lesson.module < 0)
  const isOpen = (title: string) => opened?.[moduleKey(title)] ?? true

  // ---- dragging -----------------------------------------------------------------------------

  const startDrag = (event: DragEvent, next: Exclude<Dragging, null>) => {
    draggingRef.current = next
    setDragging(next)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', next.kind === 'lesson' ? next.target : next.title)
  }
  const endDrag = () => {
    draggingRef.current = null
    setDragging(null)
    setIndicator(null)
  }
  const half = (event: DragEvent): 'before' | 'after' => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after'
  }
  const lessonsOf = (module: number) => course.lessons.filter((item) => item.module === module)

  /** Over a lesson row: a lesson lands before or after it; a module, before or after its module. */
  const overLesson = (event: DragEvent, lesson: IndexedLesson) => {
    const drag = draggingRef.current
    if (drag?.kind !== 'lesson') return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const siblings = lessonsOf(lesson.module)
    const at = siblings.indexOf(lesson)
    const before = half(event) === 'before' ? lesson.target : (siblings[at + 1]?.target ?? null)
    setIndicator({ kind: 'lesson', place: { module: lesson.module, before } })
  }
  const overModule = (event: DragEvent, index: number) => {
    const drag = draggingRef.current
    if (drag === null) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (drag.kind === 'lesson') {
      // On a module's name: at the start of its lessons.
      const first = lessonsOf(index)[0]?.target ?? null
      setIndicator({ kind: 'lesson', place: { module: index, before: first } })
    } else {
      setIndicator({ kind: 'module', before: half(event) === 'before' ? index : index + 1 })
    }
  }
  const overEnd = (event: DragEvent, module: number) => {
    if (draggingRef.current?.kind !== 'lesson') return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setIndicator({ kind: 'lesson', place: { module, before: null } })
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    const drag = draggingRef.current
    const at = indicator
    endDrag()
    if (drag === null || at === null || busy) return
    if (drag.kind === 'lesson' && at.kind === 'lesson') {
      const slot = dropSlot(course, drag.target, at.place)
      if (slot !== null) void structure.moveLesson(drag.target, slot.module, slot.position)
    } else if (drag.kind === 'module' && at.kind === 'module') {
      const to = at.before > drag.index ? at.before - 1 : at.before
      if (to !== drag.index) void structure.moveModule(drag, to)
    }
  }

  // ---- keyboard on the handles --------------------------------------------------------------

  const lessonKeys = (event: KeyboardEvent, lesson: IndexedLesson) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const slot = stepLesson(course, lesson.target, event.key === 'ArrowUp' ? -1 : 1)
    if (slot === null || busy) return
    focusHandle.current = `lesson:${lesson.target}`
    void structure.moveLesson(lesson.target, slot.module, slot.position)
  }
  const moduleKeys = (event: KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const move = stepModule(course, index, event.key === 'ArrowUp' ? -1 : 1)
    if (move === null || busy) return
    const title = course.modules[index] ?? ''
    focusHandle.current = `module:${title}`
    void structure.moveModule({ index: move.from, title }, move.to)
  }

  // ---- adding -------------------------------------------------------------------------------

  const addLesson = async (module: number, title: string) => {
    const target = await structure.addLesson({
      title,
      module,
      position: endOf(course, module),
    })
    if (target === null) return false
    setAdding(null)
    props.onCreated(target)
    return true
  }

  const removeLesson = async (lesson: IndexedLesson) => {
    const order = course.lessons
    const at = order.indexOf(lesson)
    const next = order[at + 1] ?? order[at - 1] ?? null
    const removed = await structure.removeLesson(lesson.target, lesson.title, lesson.path)
    if (removed && current !== null && sameTarget(current, lesson.target)) {
      props.onCurrentRemoved(next?.target ?? null)
    }
  }

  // Where the module to remove stands now (the course may have been read again since the menu).
  const removingAt =
    removing === null
      ? -1
      : course.modules[removing.index] === removing.title
        ? removing.index
        : course.modules.indexOf(removing.title)
  const removal = removingAt < 0 ? null : moduleRemoval(course, removingAt)
  const removingName = removing?.title ?? ''

  const lessonRow = (lesson: IndexedLesson): ReactNode => (
    <LessonRow
      key={lesson.target}
      {...props}
      hintId={hintId}
      lesson={lesson}
      renaming={renaming === `lesson:${lesson.target}`}
      onRename={(on) => {
        setRenaming(on ? `lesson:${lesson.target}` : null)
      }}
      dragging={dragging?.kind === 'lesson' && sameTarget(dragging.target, lesson.target)}
      indicator={
        indicator?.kind === 'lesson' &&
        indicator.place.module === lesson.module &&
        indicator.place.before !== null &&
        sameTarget(indicator.place.before, lesson.target)
      }
      onDragStart={(event) => {
        startDrag(event, { kind: 'lesson', target: lesson.target })
      }}
      onDragEnd={endDrag}
      onDragOver={(event) => {
        overLesson(event, lesson)
      }}
      onDrop={drop}
      onHandleKey={(event) => {
        lessonKeys(event, lesson)
      }}
      onMoveTo={(module) => {
        void structure.moveLesson(lesson.target, module, endOf(course, module, lesson.target))
      }}
      onStep={(delta) => {
        const slot = stepLesson(course, lesson.target, delta)
        if (slot !== null) void structure.moveLesson(lesson.target, slot.module, slot.position)
      }}
      onRemove={() => {
        void removeLesson(lesson)
      }}
    />
  )

  // Where a dragged lesson lands at the end of a module (or of the lessons before the first
  // module). Always there, at the same height, so nothing moves under the pointer as a drag starts.
  const endZone = (module: number, empty: boolean, loose = false) => {
    const active =
      indicator?.kind === 'lesson' &&
      indicator.place.module === module &&
      indicator.place.before === null
    const labelled = empty && !loose
    return (
      <li
        className="crs-struct-end"
        data-empty={labelled ? '' : undefined}
        data-active={active ? '' : undefined}
        onDragOver={(event) => {
          overEnd(event, module)
        }}
        onDrop={drop}
      >
        {labelled ? (
          <span className="crs-struct-empty">
            {dragging?.kind === 'lesson' ? text.dropHere : text.moduleEmpty}
          </span>
        ) : null}
      </li>
    )
  }

  return (
    <div
      ref={root}
      className="crs-struct"
      data-dragging={dragging === null ? undefined : dragging.kind}
      // The pointer takes over: the keyboard's handle is no longer held.
      onPointerDownCapture={() => {
        focusHandle.current = null
      }}
    >
      <div className="crs-struct-actions">
        <Button
          size="sm"
          icon={<Plus />}
          disabled={busy}
          onClick={() => {
            setAdding({ kind: 'lesson', module: defaultModule(course, current) })
          }}
        >
          {text.newLesson}
        </Button>
        <Button
          size="sm"
          icon={<FolderPlus />}
          disabled={busy}
          onClick={() => {
            setAdding({ kind: 'module' })
          }}
        >
          {text.newModule}
        </Button>
      </div>
      <StatusLine structure={structure} />
      <p className="ui-visually-hidden" id={hintId}>
        {text.handleHint}
      </p>
      <ul className="crs-struct-list" aria-label={text.structure}>
        {loose.length > 0 ||
        (adding?.kind === 'lesson' && adding.module === -1) ||
        course.modules.length > 0 ? (
          <li className="crs-struct-loose">
            <ul className="crs-struct-lessons" aria-label={text.loose}>
              {loose.map(lessonRow)}
              {adding?.kind === 'lesson' && adding.module === -1 ? (
                <AddRow
                  label={text.lessonName}
                  onCancel={() => {
                    setAdding(null)
                  }}
                  onCommit={(title) => addLesson(-1, title)}
                />
              ) : null}
              {course.modules.length > 0 ? endZone(-1, loose.length === 0, true) : null}
            </ul>
          </li>
        ) : null}
        {course.modules.map((title, index) => (
          <ModuleGroup
            key={`${String(index)}:${title}`}
            hintId={hintId}
            course={course}
            index={index}
            title={title}
            open={isOpen(title)}
            renaming={renaming === `module:${title}`}
            onRename={(on) => {
              setRenaming(on ? `module:${title}` : null)
            }}
            onCommitRename={(name) => structure.renameModule({ index, title }, name)}
            onToggle={(open) => {
              onToggleModule(title, open)
            }}
            dragging={dragging?.kind === 'module' && dragging.index === index}
            indicatorBefore={indicator?.kind === 'module' && indicator.before === index}
            indicatorAfter={
              indicator?.kind === 'module' &&
              indicator.before === index + 1 &&
              index === course.modules.length - 1
            }
            onDragStart={(event) => {
              startDrag(event, { kind: 'module', index, title })
            }}
            onDragEnd={endDrag}
            onDragOver={(event) => {
              overModule(event, index)
            }}
            onDrop={drop}
            onHandleKey={(event) => {
              moduleKeys(event, index)
            }}
            onStep={(delta) => {
              const move = stepModule(course, index, delta)
              if (move !== null && !busy) void structure.moveModule({ index, title }, move.to)
            }}
            onAddLesson={() => {
              if (!isOpen(title)) onToggleModule(title, true)
              setAdding({ kind: 'lesson', module: index })
            }}
            busy={busy}
            onRemove={() => {
              if (!busy) setRemoving({ index, title })
            }}
          >
            {lessonsOf(index).map(lessonRow)}
            {adding?.kind === 'lesson' && adding.module === index ? (
              <AddRow
                label={text.lessonName}
                onCancel={() => {
                  setAdding(null)
                }}
                onCommit={(name) => addLesson(index, name)}
              />
            ) : null}
            {endZone(index, lessonsOf(index).length === 0)}
          </ModuleGroup>
        ))}
        {adding?.kind === 'module' ? (
          <AddRow
            label={text.moduleName}
            module
            onCancel={() => {
              setAdding(null)
            }}
            onCommit={async (name) => {
              const saved = await structure.addModule(name, course.modules.length)
              if (saved) setAdding(null)
              return saved
            }}
          />
        ) : null}
      </ul>
      <ConfirmDialog
        open={removal !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title={text.removeModuleTitle(removingName)}
        description={removal === null ? '' : text.removeModuleText(removal.lessons, removal.into)}
        confirmLabel={text.removeModuleConfirm}
        tone="danger"
        onConfirm={() => {
          if (removing !== null && removingAt >= 0) {
            void structure.removeModule({ index: removingAt, title: removing.title })
          }
          setRemoving(null)
        }}
      />
    </div>
  )
}

/**
 * A row's menu: an item that opens a field (rename, a new lesson) keeps the keyboard in that field
 * instead of handing it back to the menu's button.
 */
function useMenuFocus() {
  const choseRef = useRef(false)
  const markChosen = () => {
    choseRef.current = true
  }
  const keepFocus = (event: Event) => {
    if (!choseRef.current) return
    choseRef.current = false
    event.preventDefault()
    // The field appeared while the menu still held the keyboard: it gets it now.
    document.querySelector<HTMLInputElement>('.crs-struct input.crs-struct-input')?.focus()
  }
  return { markChosen, keepFocus }
}

/** What the last operation said, with "Desfazer" or the choices an orphan lesson needs. */
function StatusLine({ structure }: { structure: StructureControls }) {
  const { status } = structure
  if (status.kind === 'idle' || status.kind === 'busy') {
    return (
      <p className="crs-struct-status" role="status" data-state={status.kind}>
        {status.kind === 'busy' ? text.outlineSaving : ''}
      </p>
    )
  }
  if (status.kind === 'orphan') {
    const name = status.path.slice(status.path.lastIndexOf('/') + 1)
    return (
      <div className="crs-struct-status" role="alert" data-tone="negative">
        <p className="crs-struct-status-title">{text.orphanTitle}</p>
        <p>{text.orphanText(name)}</p>
        <div className="crs-struct-status-actions">
          <Button size="sm" variant="primary" onClick={() => void structure.linkOrphan()}>
            {text.orphanRetry}
          </Button>
          <Button size="sm" variant="danger" onClick={() => void structure.trashOrphan()}>
            {text.orphanTrash}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div
      className="crs-struct-status"
      role={status.tone === 'negative' ? 'alert' : 'status'}
      data-tone={status.tone}
    >
      <p>{status.message}</p>
      <div className="crs-struct-status-actions">
        {status.undo === undefined ? null : (
          <Button size="sm" onClick={() => void structure.undo()}>
            {text.undo}
          </Button>
        )}
        <IconButton label={text.dismiss} icon={<X />} onClick={structure.dismiss} />
      </div>
    </div>
  )
}

/** A row typed in place: Enter saves, Escape (or leaving it empty) cancels. */
function AddRow({
  label,
  module = false,
  onCommit,
  onCancel,
}: {
  label: string
  module?: boolean
  onCommit: (value: string) => Promise<boolean>
  onCancel: () => void
}) {
  return (
    <li className="crs-struct-adding" data-module={module ? '' : undefined}>
      <InlineName label={label} initial="" onCommit={onCommit} onCancel={onCancel} />
    </li>
  )
}

/** A name typed in place: Enter saves (and stays open if the save is refused), Escape cancels. */
function InlineName({
  label,
  initial,
  onCommit,
  onCancel,
}: {
  label: string
  initial: string
  onCommit: (value: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  const hintId = useId()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const commit = () => {
    const name = value.replace(/\s+/gu, ' ').trim()
    if (name === '' || name === initial.trim()) {
      onCancel()
      return
    }
    setSaving(true)
    void onCommit(name).finally(() => {
      setSaving(false)
    })
  }
  return (
    <>
      <input
        ref={input}
        className="ui-input crs-struct-input"
        type="text"
        autoComplete="off"
        aria-label={label}
        aria-describedby={hintId}
        value={value}
        disabled={saving}
        onChange={(event) => {
          setValue(event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
        }}
        onBlur={() => {
          if (!saving) onCancel()
        }}
      />
      <span id={hintId} className="ui-visually-hidden">
        {text.renameHint}
      </span>
    </>
  )
}

function LessonRow({
  course,
  current,
  lesson,
  lessonHref,
  onOpenLesson,
  structure,
  renaming,
  onRename,
  dragging,
  indicator,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onHandleKey,
  onMoveTo,
  onStep,
  onRemove,
  hintId,
}: StructureTopicsProps & {
  hintId: string
  lesson: IndexedLesson
  renaming: boolean
  onRename: (on: boolean) => void
  dragging: boolean
  indicator: boolean
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
  onHandleKey: (event: KeyboardEvent) => void
  onMoveTo: (module: number) => void
  onStep: (delta: -1 | 1) => void
  onRemove: () => void
}) {
  const isCurrent = current !== null && sameTarget(current, lesson.target)
  const pending = lesson.path === null
  const { markChosen, keepFocus } = useMenuFocus()
  const up = stepLesson(course, lesson.target, -1)
  const down = stepLesson(course, lesson.target, 1)
  return (
    <li
      className="crs-struct-lesson"
      data-current={isCurrent ? '' : undefined}
      data-dragging={dragging ? '' : undefined}
      data-indicator={indicator ? '' : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <button
        type="button"
        className="crs-struct-handle"
        data-handle={`lesson:${lesson.target}`}
        draggable
        aria-label={text.handle(lesson.title)}
        aria-describedby={hintId}
        title={text.handleHint}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onKeyDown={onHandleKey}
      >
        <GripVertical aria-hidden="true" />
      </button>
      {renaming ? (
        <InlineName
          label={text.renameField(lesson.title)}
          initial={lesson.title}
          onCancel={() => {
            onRename(false)
          }}
          onCommit={async (title) => {
            const saved = await structure.renameLesson(lesson.target, title, lesson.path)
            if (saved) onRename(false)
            return saved
          }}
        />
      ) : (
        <a
          className="crs-struct-link"
          href={lessonHref(lesson.target)}
          aria-current={isCurrent ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault()
            onOpenLesson(lesson.target, withModifier(event))
          }}
          onDoubleClick={() => {
            onRename(true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'F2') {
              event.preventDefault()
              onRename(true)
            }
          }}
        >
          {isCurrent ? <span className="crs-topic-bar" aria-hidden="true" /> : null}
          {pending ? <CircleDashed className="crs-struct-pending" aria-hidden="true" /> : null}
          <span className="crs-struct-title">{lesson.title}</span>
          {pending ? <span className="crs-topic-tag">{text.pendingShort}</span> : null}
        </a>
      )}
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            className="crs-struct-more"
            label={text.lessonMenu(lesson.title)}
            icon={<Ellipsis />}
          />
        </MenuTrigger>
        <MenuContent align="end" onCloseAutoFocus={keepFocus}>
          <MenuItem
            icon={<Pencil aria-hidden="true" />}
            shortcut="F2"
            onSelect={() => {
              markChosen()
              onRename(true)
            }}
          >
            {text.renameLesson}
          </MenuItem>
          {course.modules.length === 0 ? null : (
            <MenuSub>
              <MenuSubTrigger icon={<ChevronRight aria-hidden="true" />}>
                {text.moveTo}
              </MenuSubTrigger>
              <MenuSubContent>
                <MenuItem
                  disabled={lesson.module === -1}
                  onSelect={() => {
                    onMoveTo(-1)
                  }}
                >
                  {text.loose}
                </MenuItem>
                {course.modules.map((name, index) => (
                  <MenuItem
                    key={`${String(index)}:${name}`}
                    disabled={lesson.module === index}
                    onSelect={() => {
                      onMoveTo(index)
                    }}
                  >
                    {name}
                  </MenuItem>
                ))}
              </MenuSubContent>
            </MenuSub>
          )}
          <MenuItem
            icon={<ArrowUp aria-hidden="true" />}
            disabled={up === null}
            onSelect={() => {
              onStep(-1)
            }}
          >
            {text.moveUp}
          </MenuItem>
          <MenuItem
            icon={<ArrowDown aria-hidden="true" />}
            disabled={down === null}
            onSelect={() => {
              onStep(1)
            }}
          >
            {text.moveDown}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<Trash2 aria-hidden="true" />} tone="danger" onSelect={onRemove}>
            {text.trash}
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  )
}

function ModuleGroup({
  course,
  index,
  title,
  open,
  renaming,
  onRename,
  onCommitRename,
  onToggle,
  dragging,
  indicatorBefore,
  indicatorAfter,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onHandleKey,
  onStep,
  onAddLesson,
  onRemove,
  children,
  hintId,
  busy,
}: {
  hintId: string
  /** An operation runs or the course shown is not yet the one it left: no move nor removal. */
  busy: boolean
  course: IndexedCourse
  index: number
  title: string
  open: boolean
  renaming: boolean
  onRename: (on: boolean) => void
  onCommitRename: (name: string) => Promise<boolean>
  onToggle: (open: boolean) => void
  dragging: boolean
  indicatorBefore: boolean
  indicatorAfter: boolean
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
  onHandleKey: (event: KeyboardEvent) => void
  onStep: (delta: -1 | 1) => void
  onAddLesson: () => void
  onRemove: () => void
  children: ReactNode
}) {
  const listId = useId()
  const count = course.lessons.filter((lesson) => lesson.module === index).length
  const { markChosen, keepFocus } = useMenuFocus()
  return (
    <li
      className="crs-struct-module"
      data-dragging={dragging ? '' : undefined}
      data-indicator-before={indicatorBefore ? '' : undefined}
      data-indicator-after={indicatorAfter ? '' : undefined}
    >
      <div className="crs-struct-module-head" onDragOver={onDragOver} onDrop={onDrop}>
        <button
          type="button"
          className="crs-struct-handle"
          data-handle={`module:${title}`}
          draggable
          aria-label={text.moduleHandle(title)}
          aria-describedby={hintId}
          title={text.handleHint}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onKeyDown={onHandleKey}
        >
          <GripVertical aria-hidden="true" />
        </button>
        {renaming ? (
          <InlineName
            label={text.renameModuleField(title)}
            initial={title}
            onCancel={() => {
              onRename(false)
            }}
            onCommit={async (name) => {
              const saved = await onCommitRename(name)
              if (saved) onRename(false)
              return saved
            }}
          />
        ) : (
          <button
            type="button"
            className="crs-struct-module-toggle"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => {
              onToggle(!open)
            }}
            onDoubleClick={() => {
              onRename(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'F2') {
                event.preventDefault()
                onRename(true)
              }
            }}
          >
            <ChevronRight className="crs-topics-caret" aria-hidden="true" />
            <span className="crs-struct-module-title">{title}</span>
            <span className="crs-topics-module-count" aria-hidden="true">
              {count}
            </span>
          </button>
        )}
        <Menu>
          <MenuTrigger asChild>
            <IconButton
              className="crs-struct-more"
              label={text.moduleMenu(title)}
              icon={<Ellipsis />}
            />
          </MenuTrigger>
          <MenuContent align="end" onCloseAutoFocus={keepFocus}>
            <MenuItem
              icon={<Plus aria-hidden="true" />}
              onSelect={() => {
                markChosen()
                onAddLesson()
              }}
            >
              {text.newLessonIn(title)}
            </MenuItem>
            <MenuItem
              icon={<Pencil aria-hidden="true" />}
              shortcut="F2"
              onSelect={() => {
                markChosen()
                onRename(true)
              }}
            >
              {text.renameModule}
            </MenuItem>
            <MenuItem
              icon={<ArrowUp aria-hidden="true" />}
              disabled={busy || index === 0}
              onSelect={() => {
                onStep(-1)
              }}
            >
              {text.moveUp}
            </MenuItem>
            <MenuItem
              icon={<ArrowDown aria-hidden="true" />}
              disabled={busy || index === course.modules.length - 1}
              onSelect={() => {
                onStep(1)
              }}
            >
              {text.moveDown}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 aria-hidden="true" />}
              tone="danger"
              disabled={busy}
              onSelect={onRemove}
            >
              {text.removeModule}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <div
        id={listId}
        className="crs-struct-module-body"
        data-open={open ? '' : undefined}
        inert={!open}
      >
        <ul className="crs-struct-lessons" aria-label={title}>
          {children}
        </ul>
      </div>
    </li>
  )
}
