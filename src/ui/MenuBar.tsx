import { ChevronRight } from 'lucide-react'
import { Menubar as RadixMenubar } from 'radix-ui'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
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
import type { MenuBarEntry, MenuBarItem } from './menu-bar-entries'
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

export type {
  MenuBarEntry,
  MenuBarHeading,
  MenuBarItem,
  MenuBarSeparator,
} from './menu-bar-entries'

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
  /**
   * The top item that holds the items that do not fit in the bar's width ("Mais"), and what is
   * said for it ("Mais áreas").
   */
  more: { label: string; name?: string }
  className?: string
  openDelayMs?: number
  closeDelayMs?: number
}

type OpenedBy = 'hover' | 'press' | 'keyboard'

/**
 * How the bar fits its width, tried in this order until every item fits: everything; names
 * without icons; then the items at the end (Configurações) by their icon alone. When even that
 * does not fit, the last items before the end move, one by one from the last, into "Mais".
 */
const FITS = ['full', 'labels', 'compact'] as const
type Fit = (typeof FITS)[number]

interface Fitted {
  fit: Fit
  /** How many of the items before the end are in "Mais", counted from the last. */
  hidden: number
}

/** The value of the "Mais" menu (no menu of the bar may use it). */
const MORE = '\u0000more'

/**
 * Where an item's right edge is in the bar's layout. An item sliding to a new place (useLayoutShift)
 * is drawn shifted by a transform for a moment; what fits is about where it is, not where it is
 * drawn on its way (measured as drawn, a bar asked to fit mid-slide would put every area in "Mais").
 */
function laidOutRight(item: HTMLElement): number {
  const box = item.getBoundingClientRect()
  const transform = getComputedStyle(item).transform
  if (transform === 'none') return box.right
  const { a, d, e } = new DOMMatrixReadOnly(transform)
  if (a === 1 && d === 1) return box.right - e
  // Growing in as it appears, about its centre.
  return box.left + box.width / 2 - e + item.offsetWidth / 2
}

/**
 * Finds how the bar's items fit in its own width, by trying each way on the bar and measuring it
 * (synchronously: the person never sees the tries). The way found is left on the bar, as rendered
 * for it, and returned.
 */
function fitBar(bar: HTMLElement): Fitted {
  const movable = [...bar.querySelectorAll<HTMLElement>('.ui-menubar-trigger[data-movable]')]
  const more = bar.querySelector<HTMLElement>('.ui-menubar-trigger[data-more]')
  const apply = ({ fit, hidden }: Fitted) => {
    bar.dataset['fit'] = fit
    movable.forEach((trigger, index) => {
      trigger.toggleAttribute('data-overflow', index >= movable.length - hidden)
    })
    more?.toggleAttribute('data-overflow', hidden === 0)
  }
  const fits = () => {
    const edge = bar.getBoundingClientRect().right + 0.5
    for (const trigger of bar.querySelectorAll<HTMLElement>(
      '.ui-menubar-trigger:not([data-overflow])',
    )) {
      if (laidOutRight(trigger) > edge) return false
    }
    return true
  }
  for (const fit of FITS) {
    apply({ fit, hidden: 0 })
    if (fits()) return { fit, hidden: 0 }
  }
  let hidden = 1
  for (; hidden < movable.length; hidden++) {
    apply({ fit: 'compact', hidden })
    if (fits()) return { fit: 'compact', hidden }
  }
  apply({ fit: 'compact', hidden })
  return { fit: 'compact', hidden }
}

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
  more,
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
  // The bar never draws an item over another or past its edge: it measures how its items fit
  // whenever its width, its items, what sits beside it in its row, the text's size or spacing (on
  // <html>) or the fonts change. The fit is written to the bar's elements at once (fitBar), so
  // it is there before the frame is drawn; the state below only follows.
  const [fitted, setFitted] = useState<Fitted>({ fit: 'full', hidden: 0 })
  const refit = useCallback(() => {
    const bar = root.current
    if (bar === null) return
    const next = fitBar(bar)
    setFitted((last) => (last.fit === next.fit && last.hidden === next.hidden ? last : next))
  }, [])
  const shape = menus
    .map((menu) =>
      [
        menu.id,
        menu.label,
        menu.meta ?? '',
        menu.icon === undefined ? '' : 'i',
        menu.end === true,
        menu.groupStart === true,
      ]
        .map(String)
        .join('\u0001'),
    )
    .join('\u0002')
  // Before the items slide (below), so they slide to where they fit.
  useLayoutEffect(refit, [refit, shape])
  useEffect(() => {
    const bar = root.current
    if (bar === null) return
    const resized = new ResizeObserver(refit)
    resized.observe(bar)
    const restyled = new MutationObserver(refit)
    restyled.observe(document.documentElement, { attributes: true })
    // What sits beside the bar in its row (a profile chip whose level arrives) grows in a render of
    // its own. The resize observer would fit the bar only at the next frame, and until then
    // anything that runs (a click, a measure) finds the bar's last items under it: the bar fits
    // again in the same task instead. Its own changes (the fit's, a menu opening) are not these,
    // nor are the row's own attributes (hidden from screen readers while a dialog is open).
    const row = bar.parentElement
    const besides = new MutationObserver((records) => {
      const changed = records.some(
        (record) =>
          !bar.contains(record.target) && (record.target !== row || record.type === 'childList'),
      )
      if (changed) refit()
    })
    if (row !== null) {
      besides.observe(row, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      })
    }
    document.fonts.addEventListener('loadingdone', refit)
    return () => {
      resized.disconnect()
      restyled.disconnect()
      besides.disconnect()
      document.fonts.removeEventListener('loadingdone', refit)
    }
  }, [refit])
  // Items that change places (an area moved or shown again) slide there.
  useLayoutShift(
    root,
    menus.map((menu) => menu.id),
  )

  const movable = menus.filter((menu) => menu.end !== true)
  const overflow = new Set(movable.slice(movable.length - fitted.hidden).map((menu) => menu.id))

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

  // A menu whose top item moved into "Mais" (or "Mais" itself, gone) closes.
  useEffect(() => {
    const open = current.current
    if (open === '') return
    if (overflow.has(open) || (open === MORE && fitted.hidden === 0)) show('')
  })

  /** The mouse's first move over a top item, once per visit (see its onPointerMove). */
  const hoverTrigger = (id: string, event: PointerEvent<HTMLButtonElement>) => {
    clearClose()
    clearOpen()
    if (current.current === id) return
    if (current.current !== '') {
      const { dx, dy } = motion.current
      const passingDown = dy > 0 && dy >= Math.abs(dx)
      const by = openedBy.current === 'keyboard' ? 'keyboard' : 'hover'
      const trigger = event.currentTarget
      const go = () => {
        show(id, by)
        if (by === 'keyboard') trigger.focus()
      }
      if (passingDown) openTimer.current = setTimeout(go, SWITCH_GRACE_MS)
      else go()
      return
    }
    openTimer.current = setTimeout(() => {
      openTimer.current = null
      show(id, 'hover')
    }, openDelayMs)
  }

  /** What every top item does with the pointer, "Mais" included (its value is on it). */
  const pointerHandlers = {
    onPointerEnter: (event: PointerEvent<HTMLButtonElement>) => {
      // Radix would switch menus here (and move the keyboard). Browsers also send this when the
      // screen changes under a pointer at rest (a menu closing): the bar waits for the pointer to
      // move over the item.
      event.preventDefault()
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const id = event.currentTarget.dataset['menu'] ?? ''
      if (event.pointerType !== 'mouse' || event.buttons !== 0) return
      if (movedOver.current === id) return
      movedOver.current = id
      hoverTrigger(id, event)
    },
    onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => {
      if (movedOver.current === event.currentTarget.dataset['menu']) movedOver.current = null
      if (event.pointerType !== 'mouse') return
      clearOpen()
      if (current.current !== '') scheduleClose()
    },
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      // Pressing does not open the menu (Radix would): a click goes to the place.
      pointer.current = event.pointerType
      event.preventDefault()
    },
  }

  /** A top item's menu, below it. */
  const content = (entries: () => readonly MenuBarEntry[]) => (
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
          // A press on a top item is the top item's (a second tap goes, a click goes): the menu
          // does not close under it first.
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
            (active instanceof Element && active.closest('[data-radix-menubar-content]') !== null)
          if (back?.isConnected === true && lost) back.focus({ preventScroll: true })
        }}
      >
        <Entries get={entries} />
      </RadixMenubar.Content>
    </RadixMenubar.Portal>
  )

  const moved = movable.filter((menu) => overflow.has(menu.id))
  const moreHoldsCurrent = moved.some((menu) => menu.current === true)
  /** "Mais": the items that do not fit, each a place with its menu as a submenu. */
  const moreMenu = (
    <RadixMenubar.Menu key={MORE} value={MORE}>
      <RadixMenubar.Trigger
        className="ui-menubar-trigger"
        data-more=""
        data-overflow={fitted.hidden === 0 ? '' : undefined}
        data-holds-current={moreHoldsCurrent ? '' : undefined}
        data-menu={MORE}
        disabled={fitted.hidden === 0}
        {...pointerHandlers}
        onClick={() => {
          // It is no place: a click opens its menu (one opened by hovering stays open).
          if (current.current === MORE && openedBy.current === 'press') {
            show('')
            return
          }
          clearOpen()
          clearClose()
          show(MORE, 'press')
        }}
        onKeyDown={() => {
          openedBy.current = 'keyboard'
          clearClose()
          pointer.current = 'mouse'
        }}
      >
        <Label label={more.label} name={more.name} />
      </RadixMenubar.Trigger>
      {content(() =>
        moved.map((menu): MenuBarItem => ({
          kind: 'item',
          id: menu.id,
          label: menu.label,
          icon: menu.icon,
          ...(menu.meta === undefined ? {} : { meta: menu.meta }),
          ...(menu.name === undefined ? {} : { name: menu.name }),
          ...(menu.current === undefined ? {} : { current: menu.current }),
          onActivate: menu.onActivate,
          children: menu.entries,
        })),
      )}
    </RadixMenubar.Menu>
  )
  const firstEnd = menus.findIndex((menu) => menu.end === true)

  return (
    <ControllerContext value={controller}>
      <RadixMenubar.Root
        ref={root}
        className={['ui-menubar', className].filter(Boolean).join(' ')}
        data-fit={fitted.fit}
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
        {menus.map((menu, index) => {
          const hidden = overflow.has(menu.id)
          return [
            index === firstEnd ? moreMenu : null,
            <RadixMenubar.Menu key={menu.id} value={menu.id}>
              <WithContextMenu menu={menu} bar={root}>
                <RadixMenubar.Trigger
                  className="ui-menubar-trigger"
                  data-motion-key={menu.id}
                  data-movable={menu.end === true ? undefined : ''}
                  data-overflow={hidden ? '' : undefined}
                  data-has-icon={menu.icon === undefined ? undefined : ''}
                  data-group-start={menu.groupStart === true ? '' : undefined}
                  data-end={menu.end === true ? '' : undefined}
                  aria-current={menu.current === true ? 'page' : undefined}
                  data-menu={menu.id}
                  disabled={hidden}
                  {...pointerHandlers}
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
              {content(menu.entries)}
            </RadixMenubar.Menu>,
          ]
        })}
        {firstEnd === -1 ? moreMenu : null}
      </RadixMenubar.Root>
    </ControllerContext>
  )
}
