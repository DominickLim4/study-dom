import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { AppLocation, DesktopShell } from '@/platform/types'
import { useSession } from '@/session'
import { navigate } from '@/app/router'
import { ranFromKeyboardWithin, runCommand } from '@/app/commands/registry'
import { UpdateNoticeView } from '@/app/offline/OfflineContext'
import { useAppUpdateControls } from '@/app/updates/AppUpdateContext'
import { useAnnounce } from '@/app/shell/Announcer'
import { quitAnswer, runMenuCommand } from './menu'
import { desktopShellStrings as text } from './strings'

// The installed app's window around the shell: on a Mac the top bar is the title bar (the
// system's buttons over its left end, dragging it moves the window), the system's menu bar runs
// the app's commands, quitting waits until what is open is saved, and the app says so when it runs
// from where it cannot update itself. On Windows `titleBar` is null and the shell sends nothing:
// nothing here changes there.

const DesktopWindowContext = createContext<DesktopShell | null>(null)

/** The installed app's window, for the frames around the screens; none in a browser. */
export function DesktopWindowProvider({
  desktop,
  children,
}: {
  desktop: DesktopShell | null
  children: ReactNode
}) {
  return <DesktopWindowContext value={desktop}>{children}</DesktopWindowContext>
}

export function useDesktopWindow(): DesktopShell | null {
  return useContext(DesktopWindowContext)
}

/**
 * The attributes a frame's root takes from the window (the shell's, and the setup screens'):
 * whether the page draws the title bar (not in full screen, where the system's buttons leave) and
 * the room its buttons take. `regions` become the title bar: dragging them moves the window.
 */
export function useDesktopTitleBar(regions: RefObject<HTMLElement | null>[]): {
  'data-titlebar'?: 'integrated'
  style?: Record<string, string>
} {
  const desktop = useDesktopWindow()
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => desktop?.onFullScreen(setFullScreen), [desktop])
  useEffect(() => {
    if (desktop?.titleBar == null) return
    const stops = regions.flatMap((region) =>
      region.current === null ? [] : [desktop.dragRegion(region.current)],
    )
    return () => {
      for (const stop of stops) stop()
    }
    // The regions are refs of elements the shell always renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop])
  if (desktop?.titleBar == null || fullScreen) return {}
  return {
    'data-titlebar': 'integrated',
    style: { '--window-buttons': `${String(desktop.titleBar.buttonsWidth)}px` },
  }
}

/** The theme's frame color, read once the theme's styles apply. */
function frameColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--frame').trim()
}

export function DesktopShellHost() {
  const desktop = useDesktopWindow()
  const session = useSession()
  const announce = useAnnounce()
  const updates = useAppUpdateControls()
  const [location, setLocation] = useState<AppLocation>('installed')
  const [locationSeen, setLocationSeen] = useState(false)

  useEffect(() => {
    if (desktop === null) return
    return desktop.onQuit(
      quitAnswer({
        flush: () => session.flushPending(),
        onBlocked: () => {
          announce(text.quitBlocked, 'negative')
        },
      }),
    )
  }, [announce, desktop, session])

  useEffect(() => {
    if (desktop === null) return
    return desktop.onMenuCommand((command) => {
      runMenuCommand(command, {
        run: runCommand,
        ranFromKeyboardWithin,
        checkForUpdate: () => {
          navigate({ name: 'settings', section: 'sobre' })
          updates?.checkNow()
        },
      })
    })
  }, [desktop, updates])

  useEffect(() => {
    if (desktop === null) return
    let live = true
    desktop.location().then(
      (where) => {
        if (live) setLocation(where)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [desktop])

  // The window shows the theme's frame color behind the page, now and at the next start, so the
  // first paint of a dark theme is not a white flash.
  useEffect(() => {
    if (desktop === null) return
    let frame = 0
    const follow = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        desktop.setBackground(frameColor())
      })
    }
    follow()
    const observer = new MutationObserver(follow)
    observer.observe(document.documentElement, { attributes: true })
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [desktop])

  if (location === 'installed' || locationSeen) return null
  return (
    <UpdateNoticeView
      message={location === 'translocated' ? text.translocated : text.diskImage}
      action={text.understood}
      busy={false}
      negative
      onAction={() => {
        setLocationSeen(true)
      }}
    />
  )
}
