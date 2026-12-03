import { Check, Ellipsis } from 'lucide-react'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { IconButton } from './IconButton'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from './Menu'
import './task-list.css'

// Task rows as pure presentation: what a row says and does comes in as props. A TaskScope makes
// every row inside it one keyboard stop: the arrows move between rows (across groups), and when a
// focused row leaves the list the row now in its place takes the focus.

const CHECK = 'input[data-task-check]'

export interface TaskScopeProps {
  children: ReactNode
  className?: string
}

export function TaskScope({ children, className }: TaskScopeProps) {
  const root = useRef<HTMLDivElement>(null)
  const active = useRef<{ box: HTMLInputElement | null; index: number }>({ box: null, index: 0 })
  const focusedInside = useRef(false)

  // After every render: exactly one row is tabbable, and focus lost with a removed row comes back.
  useLayoutEffect(() => {
    const element = root.current
    if (element === null) return
    const boxes = [...element.querySelectorAll<HTMLInputElement>(CHECK)]
    if (boxes.length === 0) return
    const { box, index } = active.current
    const removed = box !== null && !box.isConnected
    const current =
      box !== null && box.isConnected && element.contains(box)
        ? box
        : (boxes[Math.min(index, boxes.length - 1)] ?? boxes[0])
    if (current === undefined) return
    for (const each of boxes) each.tabIndex = each === current ? 0 : -1
    active.current = { box: current, index: boxes.indexOf(current) }
    const lostFocus = document.activeElement === null || document.activeElement === document.body
    if (removed && focusedInside.current && lostFocus) current.focus()
  })

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target
    if (!(target instanceof HTMLInputElement) || !target.matches(CHECK)) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const boxes = [...event.currentTarget.querySelectorAll<HTMLInputElement>(CHECK)]
    const index = boxes.indexOf(target)
    let next: number
    switch (event.key) {
      case 'ArrowDown':
        next = Math.min(index + 1, boxes.length - 1)
        break
      case 'ArrowUp':
        next = Math.max(index - 1, 0)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = boxes.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    boxes[next]?.focus()
  }

  return (
    <div
      ref={root}
      className={['ui-task-scope', className].filter(Boolean).join(' ')}
      onKeyDown={move}
      onFocus={(event) => {
        focusedInside.current = true
        const target = event.target
        if (target instanceof HTMLInputElement && target.matches(CHECK)) {
          const element = root.current
          const boxes = element === null ? [] : [...element.querySelectorAll(CHECK)]
          active.current = { box: target, index: Math.max(0, boxes.indexOf(target)) }
          for (const each of boxes) (each as HTMLInputElement).tabIndex = each === target ? 0 : -1
        }
      }}
      onBlur={(event) => {
        const target = event.target
        const next = event.relatedTarget
        if (next instanceof Node && root.current?.contains(next) === true) return
        // A row removed while focused may report a blur; only a row still there really lost it.
        setTimeout(() => {
          if (target.isConnected && !root.current?.contains(document.activeElement)) {
            focusedInside.current = false
          }
        }, 0)
      }}
    >
      {children}
    </div>
  )
}

export interface TaskMenuItem {
  label: string
  /** A single key that runs the item while its row has focus, shown in the menu. */
  key?: string
  /** The item's value is the one in force. */
  current?: boolean
  run: () => void
}

export interface TaskMenuGroup {
  label: string
  items: TaskMenuItem[]
}

export interface TaskRowProps {
  text: string
  checked: boolean
  /** How deep it is nested under other tasks. */
  depth?: number
  /** A write for this row is under way. */
  busy?: boolean
  due?: { label: string; overdue?: boolean; title?: string }
  priority?: { label: string; level: 'high' | 'medium' | 'low' }
  /** The note it comes from; activating it opens the note. */
  source?: { label: string; href: string; title: string; onOpen: () => void }
  onToggle: (checked: boolean) => void
  /** Enter on the row. */
  onOpen: () => void
  menuLabel: string
  menu: TaskMenuGroup[]
}

export function TaskRow({
  text,
  checked,
  depth = 0,
  busy = false,
  due,
  priority,
  source,
  onToggle,
  onOpen,
  menuLabel,
  menu,
}: TaskRowProps) {
  const textId = useId()
  const metaId = useId()
  const box = useRef<HTMLInputElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  // Ticked here, by the person (not a row that was already done when it showed): the box pops.
  const [ticked, setTicked] = useState(false)
  const items = menu.flatMap((group) => group.items)

  const focusBox = () => {
    if (box.current?.isConnected === true) box.current.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      onOpen()
      return
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault()
      setMenuOpen(true)
      return
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.key.length !== 1) return
    const item = items.find((each) => each.key?.toLowerCase() === event.key.toLowerCase())
    if (item === undefined) return
    event.preventDefault()
    item.run()
  }

  const hasMeta = due !== undefined || priority !== undefined || source !== undefined

  return (
    <li
      className="ui-task"
      data-rise=""
      data-checked={checked || undefined}
      data-ticked={(ticked && checked) || undefined}
      data-busy={busy || undefined}
      style={{ '--task-depth': depth } as CSSProperties}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest('a') !== null) return
        event.preventDefault()
        focusBox()
        setMenuOpen(true)
      }}
    >
      <span className="ui-task-box">
        <input
          ref={box}
          type="checkbox"
          className="ui-task-check"
          data-task-check=""
          checked={checked}
          aria-labelledby={textId}
          aria-describedby={hasMeta ? metaId : undefined}
          aria-keyshortcuts="Enter Shift+F10"
          onChange={(event) => {
            setTicked(event.currentTarget.checked)
            onToggle(event.currentTarget.checked)
          }}
          onKeyDown={onKeyDown}
        />
        <Check className="ui-task-tick" aria-hidden="true" />
      </span>
      <div className="ui-task-body">
        <span className="ui-task-text" id={textId}>
          {text}
        </span>
        {hasMeta ? (
          <span className="ui-task-meta" id={metaId}>
            {due === undefined ? null : (
              <span
                className="ui-task-due ui-num"
                data-overdue={due.overdue === true || undefined}
                title={due.title}
              >
                {due.label}
              </span>
            )}
            {priority === undefined ? null : (
              <span className="ui-task-priority" data-level={priority.level}>
                {priority.label}
              </span>
            )}
            {source === undefined ? null : (
              <a
                className="ui-task-source"
                href={source.href}
                title={source.title}
                tabIndex={-1}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
                  event.preventDefault()
                  source.onOpen()
                }}
              >
                {source.label}
              </a>
            )}
          </span>
        ) : null}
      </div>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuTrigger asChild>
          <IconButton
            className="ui-task-more"
            label={menuLabel}
            icon={<Ellipsis />}
            tabIndex={-1}
          />
        </MenuTrigger>
        <MenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusBox()
          }}
        >
          {menu.map((group, index) => (
            <MenuGroup key={group.label}>
              {index === 0 ? null : <MenuSeparator />}
              <MenuLabel>{group.label}</MenuLabel>
              {group.items.map((item) => (
                <MenuItem
                  key={item.label}
                  icon={
                    <Check
                      aria-hidden="true"
                      className="ui-task-current"
                      data-on={item.current === true || undefined}
                    />
                  }
                  {...(item.key === undefined ? {} : { shortcut: item.key.toUpperCase() })}
                  onSelect={() => {
                    focusBox()
                    item.run()
                  }}
                >
                  {item.label}
                </MenuItem>
              ))}
            </MenuGroup>
          ))}
        </MenuContent>
      </Menu>
    </li>
  )
}

export interface TaskGroupProps {
  /** The group's heading; omitted for a single unnamed list. */
  title?: ReactNode
  /** A short fact beside the heading (a count). */
  aside?: ReactNode
  tone?: 'default' | 'attention'
  children: ReactNode
  /** Below the rows (a toggle for folded rows). */
  footer?: ReactNode
  headingLevel?: 2 | 3
}

export function TaskGroup({
  title,
  aside,
  tone = 'default',
  children,
  footer,
  headingLevel = 2,
}: TaskGroupProps) {
  const headingId = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <section
      className="ui-task-group"
      data-tone={tone}
      aria-labelledby={title === undefined ? undefined : headingId}
    >
      {title === undefined ? null : (
        <header className="ui-task-group-header">
          <Heading id={headingId} className="ui-task-group-title">
            {title}
          </Heading>
          {aside === undefined ? null : <span className="ui-task-group-aside ui-num">{aside}</span>}
        </header>
      )}
      <ul className="ui-task-list">{children}</ul>
      {footer}
    </section>
  )
}
