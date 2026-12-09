import { ChevronRight } from 'lucide-react'
import { Menubar as RadixMenubar } from 'radix-ui'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  openContextMenuFromKeyboard,
  tookFocus,
} from './ContextMenu'
import { useLayoutShift } from './motion'
import './menu.css'
import './menubar.css'

// An application menu bar (role=menubar), as at the top of a desktop window, whose items are also
// places: clicking a top item, or any item that opens a submenu, goes to its place; hovering opens
// its menu. Keyboard: Left/Right and Home/End move between the top items, Enter goes, Down or
// Space opens the menu, Right opens a submenu, Esc closes one level. On touch, the first tap opens
// the menu and the second goes.

/** Hovering a top item this long opens its menu (a pointer just passing by opens nothing). */
export const MENU_OPEN_DELAY_MS = 150
/** A menu opened by hovering closes this long after the pointer left it and its top item. */
export const MENU_CLOSE_DELAY_MS = 300
/**
 * While a menu is open, the pointer moving down across a neighbouring top item (on its way into
 * the open menu, below) switches only if it stays there this long; any other move switches at once.
 */
const SWITCH_GRACE_MS = 120

export interface MenuBarItem {
  kind: 'item'
  id: string
  label: string
  icon?: ReactNode
  /** A quiet fact after the label: a count, "3 de 10". */
  meta?: string
  /** What is said instead of the label and meta, when together they do not read as a phrase. */
  name?: string
  /** The place on screen now. */
  current?: boolean
  disabled?: boolean
  /** Goes to the item's place (click, Enter, or Space on an item without submenu). */
  onActivate?: () => void
  /** Its submenu, read only when it opens. */
  children?: () => readonly MenuBarEntry[]
}

export interface MenuBarHeading {
  kind: 'heading'
  id: string
  label: string
}

export interface MenuBarSeparator {
  kind: 'separator'
  id: string
}

export type MenuBarEntry = MenuBarItem | MenuBarHeading | MenuBarSeparator

export interface MenuBarMenu {
  id: string
  label: string
  icon?: ReactNode
  /** A quiet number after the label. */
  meta?: string
  /** What is said instead of the label and meta. */
  name?: string
  current?: boolean
  /** Goes to the menu's place. */
  onActivate: () => void
  /** The menu, read only when it opens. */
  entries: () => readonly MenuBarEntry[]
  /** Starts a group of items: a little room and a rule before it. */
  groupStart?: boolean
  /** Pushed to the end of the bar. */
  end?: boolean
  /** What a right click (or Shift+F10, or the menu key) on the item offers. */
  context?: readonly MenuBarContextItem[]
}

/** A row of a top item's right-click menu. */
export interface MenuBarContextItem {
  id: string
  label: string
  icon?: ReactNode
  onSelect: () => void
}

export interface MenuBarProps {
  /** The accessible name of the bar. */
  label: string
  menus: readonly MenuBarMenu[]
  className?: string
  openDelayMs?: number
  closeDelayMs?: number
}

type OpenedBy = 'hover' | 'press' | 'keyboard'

interface Controller {
  /** The pointer entered a menu or submenu. */
  enterContent: () => void
  /** The pointer left a menu or submenu. */
  leaveContent: (event: PointerEvent) => void
  /** A key was pressed inside a menu: it now stays open until closed on purpose. */
  keyInContent: () => void
  /** Goes to an item's place and closes the bar's menus. */
  activate: (item: MenuBarItem) => void
  /** The last pointer pressed: 'mouse', 'pen' or 'touch'. */
  pointerType: () => string
  setPointerType: (type: string) => void
}

const ControllerContext = createContext<Controller | null>(null)

function useController(): Controller {
  const controller = useContext(ControllerContext)
  if (controller === null) throw new Error('outside a MenuBar')
  return controller
}

function Label({
  label,
  meta,
  name,
}: {
  label: string
  meta?: string | undefined
  name?: string | undefined
}) {
  return (
    <>
      <span className="ui-menu-label" aria-hidden={name === undefined ? undefined : true}>
        {label}
      </span>
      {meta === undefined ? null : (
        <span className="ui-menu-meta" aria-hidden={name === undefined ? undefined : true}>
          {meta}
        </span>
      )}
      {name === undefined ? null : <span className="ui-visually-hidden">{name}</span>}
    </>
  )
}

function SubItem({
  item,
}: {
  item: MenuBarItem & { children: NonNullable<MenuBarItem['children']> }
}) {
  const controller = useController()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLDivElement>(null)
  return (
    <RadixMenubar.Sub open={open} onOpenChange={setOpen}>
      <RadixMenubar.SubTrigger
        ref={trigger}
        className="ui-menu-item ui-menu-sub-trigger"
        data-current={item.current === true ? '' : undefined}
        aria-current={item.current === true ? 'page' : undefined}
        {...(item.disabled === undefined ? {} : { disabled: item.disabled })}
        onPointerDown={(event) => {
          controller.setPointerType(event.pointerType)
        }}
        onClick={(event: MouseEvent<HTMLDivElement>) => {
          // A first tap on a touch screen opens the submenu; a click, or a second tap, goes.
          const open = event.currentTarget.getAttribute('data-state') === 'open'
          if (controller.pointerType() === 'touch' && !open) return
          event.preventDefault()
          controller.activate(item)
        }}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          controller.activate(item)
        }}
      >
        {item.icon}
        <Label label={item.label} meta={item.meta} name={item.name} />
        <ChevronRight className="ui-menu-sub-arrow" aria-hidden="true" />
      </RadixMenubar.SubTrigger>
      <RadixMenubar.Portal>
        <RadixMenubar.SubContent
          className="ui-menu ui-menubar-menu"
          sideOffset={4}
          alignOffset={-6}
          collisionPadding={8}
          onPointerEnter={controller.enterContent}
          onPointerLeave={controller.leaveContent}
          onKeyDown={controller.keyInContent}
          onEscapeKeyDown={(event) => {
            // Esc closes this level only (Radix would close every menu), back on its item.
            event.preventDefault()
            setOpen(false)
            trigger.current?.focus()
          }}
        >
          <Entries get={item.children} />
        </RadixMenubar.SubContent>
      </RadixMenubar.Portal>
    </RadixMenubar.Sub>
  )
}

/** The entries of a menu, read when it opens (a closed menu renders none of this). */
function Entries({ get }: { get: () => readonly MenuBarEntry[] }) {
  const controller = useController()
  return get().map((entry) => {
    if (entry.kind === 'separator') {
      return <RadixMenubar.Separator key={entry.id} className="ui-menu-separator" />
    }
    if (entry.kind === 'heading') {
      return (
        <RadixMenubar.Label key={entry.id} className="ui-menu-group-label">
          {entry.label}
        </RadixMenubar.Label>
      )
    }
    if (entry.children !== undefined) {
      return <SubItem key={entry.id} item={{ ...entry, children: entry.children }} />
    }
    return (
      <RadixMenubar.Item
        key={entry.id}
        className="ui-menu-item"
        data-current={entry.current === true ? '' : undefined}
        aria-current={entry.current === true ? 'page' : undefined}
        {...(entry.disabled === undefined ? {} : { disabled: entry.disabled })}
        onSelect={() => {
          controller.activate(entry)
        }}
      >
        {entry.icon}
        <Label label={entry.label} meta={entry.meta} name={entry.name} />
      </RadixMenubar.Item>
    )
  })
}

/** The application menu bar: see the comment at the top of this file. */
/**
 * A top item with its right-click menu, when it has one. The trigger is wrapped (the wrapper takes
 * no room in the bar) so the right-click menu's state does not replace the bar's own on the item.
 * An action that takes the item away (hiding an area) leaves the keyboard on a neighbour.
 */
function WithContextMenu({
  menu,
  bar,
  children,
}: {
  menu: MenuBarMenu
  bar: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const wrapper = useRef<HTMLSpanElement>(null)
  const neighbour = useRef<HTMLElement | null>(null)
  if (menu.context === undefined) return children
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) return
        const triggers = [
          ...(bar.current?.querySelectorAll<HTMLElement>('.ui-menubar-trigger') ?? []),
        ]
        const at = triggers.findIndex((trigger) => wrapper.current?.contains(trigger) === true)
        neighbour.current = triggers[at + 1] ?? triggers[at - 1] ?? null
      }}
    >
      <ContextMenuTrigger asChild>
        <span ref={wrapper} className="ui-menubar-slot">
          {children}
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent
        label={menu.label}
        onCloseAutoFocus={(event) => {
          if (tookFocus()) {
            event.preventDefault()
            return
          }
          if (wrapper.current?.isConnected === true) return
          event.preventDefault()
          neighbour.current?.focus()
        }}
      >
        {menu.context.map((item) => (
          <ContextMenuItem key={item.id} icon={item.icon} onSelect={item.onSelect}>
            {item.label}
          </ContextMenuItem>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function MenuBar({
  label,
  menus,
  className,
  openDelayMs = MENU_OPEN_DELAY_MS,
  closeDelayMs = MENU_CLOSE_DELAY_MS,
}: MenuBarProps) {
  const [value, setValue] = useState('')
  const current = useRef('')
  const openedBy = useRef<OpenedBy>('keyboard')
  /** Where the keyboard was before a menu opened under the pointer: it goes back there. */
  const before = useRef<HTMLElement | null>(null)
  const activated = useRef(false)
  const pointer = useRef('mouse')
  const motion = useRef({ x: 0, y: 0, dx: 0, dy: 0 })
  /** The top item the pointer has moved over since it last entered one. */
  const movedOver = useRef<string | null>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Items that change places (an area moved or shown again) slide there.
  useLayoutShift(
    root,
    menus.map((menu) => menu.id),
  )

  const clearOpen = useCallback(() => {
    if (openTimer.current !== null) clearTimeout(openTimer.current)
    openTimer.current = null
  }, [])
  const clearClose = useCallback(() => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }, [])
  useEffect(
    () => () => {
      clearOpen()
      clearClose()
    },
    [clearClose, clearOpen],
  )

  const show = useCallback((next: string, by?: OpenedBy) => {
    if (by !== undefined) openedBy.current = by
    if (next !== '' && current.current === '' && by !== 'keyboard') {
      const active = document.activeElement
      before.current =
        active instanceof HTMLElement && active !== document.body && !root.current?.contains(active)
          ? active
          : null
    }
    current.current = next
    setValue(next)
  }, [])

  const scheduleClose = useCallback(() => {
    clearClose()
    if (openedBy.current !== 'hover') return
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      if (openedBy.current === 'hover') show('')
    }, closeDelayMs)
  }, [clearClose, closeDelayMs, show])

  /**
   * A menu opened under the pointer leaves the keyboard where it was (a note being typed). The
   * menu content takes `onOpenAutoFocus` (its focus scope's mount handler) though the menubar's
   * types leave it out; it is passed through to it as is.
   */
  const keepFocus = useMemo(
    (): object => ({
      onOpenAutoFocus: (event: Event) => {
        if (openedBy.current !== 'keyboard') event.preventDefault()
      },
    }),
    [],
  )

  /**
   * A menu opened from the keyboard while its entries are still being read shows only a quiet
   * line, so its focus lands on the menu itself; Right there would switch to the next menu. When
   * the entries arrive, the keyboard moves to the first one, as if they had been there on opening.
   */
  useEffect(() => {
    if (openedBy.current !== 'keyboard' || value === '') return
    const id = root.current?.querySelector('[data-state="open"]')?.getAttribute('aria-controls')
    const menu = document.activeElement
    if (id == null || !(menu instanceof HTMLElement) || menu.id !== id) return
    const first = menu.querySelector<HTMLElement>('[role^="menuitem"]:not([data-disabled])')
    first?.focus()
  })

  const controller = useMemo<Controller>(
    () => ({
      enterContent: clearClose,
      leaveContent: (event) => {
        if (event.pointerType === 'mouse') scheduleClose()
      },
      keyInContent: () => {
        openedBy.current = 'keyboard'
        clearClose()
      },
      activate: (item) => {
        clearOpen()
        clearClose()
        activated.current = true
        show('')
        item.onActivate?.()
      },
      pointerType: () => pointer.current,
      setPointerType: (type) => {
        pointer.current = type
      },
    }),
    [clearClose, clearOpen, scheduleClose, show],
  )

  const activateMenu = (menu: MenuBarMenu) => {
    clearOpen()
    clearClose()
    activated.current = true
    show('')
    menu.onActivate()
  }

  /** The mouse's first move over a top item, once per visit (see its onPointerMove). */
  const hoverTrigger = (menu: MenuBarMenu, event: PointerEvent<HTMLButtonElement>) => {
    clearClose()
    clearOpen()
    if (current.current === menu.id) return
    if (current.current !== '') {
      const { dx, dy } = motion.current
      const passingDown = dy > 0 && dy >= Math.abs(dx)
      const by = openedBy.current === 'keyboard' ? 'keyboard' : 'hover'
      const trigger = event.currentTarget
      const go = () => {
        show(menu.id, by)
        if (by === 'keyboard') trigger.focus()
      }
      if (passingDown) openTimer.current = setTimeout(go, SWITCH_GRACE_MS)
      else go()
      return
    }
    openTimer.current = setTimeout(() => {
      openTimer.current = null
      show(menu.id, 'hover')
    }, openDelayMs)
  }

  return (
    <ControllerContext value={controller}>
      <RadixMenubar.Root
        ref={root}
        className={['ui-menubar', className].filter(Boolean).join(' ')}
        aria-label={label}
        value={value}
        loop
        onValueChange={(next) => {
          if (next === '') clearClose()
          show(next)
        }}
        onPointerMove={(event) => {
          const last = motion.current
          motion.current = {
            x: event.clientX,
            y: event.clientY,
            dx: event.clientX - last.x,
            dy: event.clientY - last.y,
          }
        }}
      >
        {menus.map((menu) => (
          <RadixMenubar.Menu key={menu.id} value={menu.id}>
            <WithContextMenu menu={menu} bar={root}>
              <RadixMenubar.Trigger
                className="ui-menubar-trigger"
                data-motion-key={menu.id}
                data-group-start={menu.groupStart === true ? '' : undefined}
                data-end={menu.end === true ? '' : undefined}
                aria-current={menu.current === true ? 'page' : undefined}
                onPointerEnter={(event) => {
                  // Radix would switch menus here (and move the keyboard). Browsers also send this
                  // when the screen changes under a pointer at rest (a menu closing): the bar waits
                  // for the pointer to move over the item.
                  event.preventDefault()
                }}
                onPointerMove={(event) => {
                  if (event.pointerType !== 'mouse' || event.buttons !== 0) return
                  if (movedOver.current === menu.id) return
                  movedOver.current = menu.id
                  hoverTrigger(menu, event)
                }}
                onPointerLeave={(event) => {
                  if (movedOver.current === menu.id) movedOver.current = null
                  if (event.pointerType !== 'mouse') return
                  clearOpen()
                  if (current.current !== '') scheduleClose()
                }}
                onPointerDown={(event) => {
                  // Pressing does not open the menu (Radix would): a click goes to the place.
                  pointer.current = event.pointerType
                  event.preventDefault()
                }}
                onClick={() => {
                  if (pointer.current === 'touch' && current.current !== menu.id) {
                    clearOpen()
                    show(menu.id, 'press')
                    return
                  }
                  activateMenu(menu)
                }}
                onKeyDown={(event) => {
                  if (menu.context !== undefined && openContextMenuFromKeyboard(event)) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    activateMenu(menu)
                    return
                  }
                  openedBy.current = 'keyboard'
                  clearClose()
                  // Clicks that follow come from the keyboard, not a touch.
                  pointer.current = 'mouse'
                }}
              >
                {menu.icon}
                <Label label={menu.label} meta={menu.meta} name={menu.name} />
              </RadixMenubar.Trigger>
            </WithContextMenu>
            <RadixMenubar.Portal>
              <RadixMenubar.Content
                className="ui-menu ui-menubar-menu"
                sideOffset={4}
                collisionPadding={8}
                onPointerEnter={controller.enterContent}
                onPointerLeave={controller.leaveContent}
                onKeyDown={controller.keyInContent}
                {...keepFocus}
                onPointerDownOutside={(event) => {
                  // A press on a top item is the top item's (a second tap goes, a click goes):
                  // the menu does not close under it first.
                  const target = event.target
                  if (target instanceof Node && root.current?.contains(target) === true) {
                    event.preventDefault()
                  }
                }}
                onCloseAutoFocus={(event) => {
                  const went = activated.current
                  activated.current = false
                  if (openedBy.current === 'keyboard' && !went) return
                  event.preventDefault()
                  if (went || current.current !== '') return
                  const back = before.current
                  before.current = null
                  const active = document.activeElement
                  const lost =
                    active === null ||
                    active === document.body ||
                    (active instanceof Element &&
                      active.closest('[data-radix-menubar-content]') !== null)
                  if (back?.isConnected === true && lost) back.focus({ preventScroll: true })
                }}
              >
                <Entries get={menu.entries} />
              </RadixMenubar.Content>
            </RadixMenubar.Portal>
          </RadixMenubar.Menu>
        ))}
      </RadixMenubar.Root>
    </ControllerContext>
  )
}
