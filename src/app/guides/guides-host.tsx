import { CircleHelp } from 'lucide-react'
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { LocalStore } from '@/platform/types'
import { Button, IconButton } from '@/ui'
import { Switch } from '@/ui/Switch'
import { registerCommands } from '@/app/commands/registry'
import { useRoute } from '@/app/router'
import { loadOpening } from '@/app/opening/opening-state'
import { strings } from '@/app/strings'
import { GUIDES_KEY, loadGuidesOn, useOpeningShown } from './guides'
import { clearSeen, loadSeen, markSeen, withSeen } from './seen'
import { hiddenAreaOf } from '@/app/shell/nav-model'
import { useNavLayout } from '@/app/shell/nav-layout'
import { mayStart, readScreen, screenFree } from './start'
import { guidesStrings } from './strings'
import './guides.css'
import { firstTarget, findTarget } from './tour/targets'
import { startingArea, tourIdFor, tourOf, type TourId } from './tours'

// The guides in the app: which area's tour runs, when one starts by itself, the "?" button, the
// palette command and the row in Configurações. The tour itself (the dimmed screen and the
// balloon) loads apart, the first time one is shown.

const Tour = lazy(() => import('./tour/Tour').then((module) => ({ default: module.Tour })))

/** How often a waiting guide looks at the screen again. */
const POLL_MS = 120
/** The screen must have its first part and be free this long before a guide starts. */
const SETTLE_MS = 350
/** After this, a guide starts even if its first part never showed (its balloon is centred). */
const GIVE_UP_MS = 5000

interface Running {
  id: TourId
  /** A new key for each showing: "?" on a running guide starts it over. */
  key: number
  /** What showed it, where the focus goes back when it ends; null when it started by itself. */
  opener: HTMLElement | null
  /** It started by itself: it waits again if the screen got busy while its code loaded. */
  auto: boolean
}

export interface GuidesControls {
  /** The device's switch; null until it has been read. */
  on: boolean | null
  /** Turns every guide on or off on this device; resolves to whether it was saved. */
  setOn: (on: boolean) => Promise<boolean>
  /** Forgets the areas seen, so each guide starts again; resolves to whether it was saved. */
  resetSeen: () => Promise<boolean>
  /**
   * Shows the guide of the area on screen, from its first step. `opener` is the control that asked
   * for it, which gets the focus back when the guide ends (Safari does not focus a clicked button).
   */
  showHere: (opener?: HTMLElement) => void
}

const GuidesContext = createContext<GuidesControls | null>(null)

export function useGuides(): GuidesControls {
  const value = useContext(GuidesContext)
  if (value === null) throw new Error('useGuides needs a GuidesHostProvider')
  return value
}

export function GuidesHostProvider({
  local,
  children,
}: {
  local: LocalStore
  children: ReactNode
}) {
  const route = useRoute()
  const openingShown = useOpeningShown()
  const [on, setOnState] = useState<boolean | null>(null)
  const [seen, setSeen] = useState<string[] | null>(null)
  const [running, setRunning] = useState<Running | null>(null)
  // Whether the opening is still to play on this device: after a reload in the middle of it, the
  // opening is not on screen until it has read its key, and no guide may start before. Read again
  // each time the opening leaves the screen; null until read.
  const [openingDue, setOpeningDue] = useState<boolean | null>(null)
  const nextKey = useRef(0)
  const here = tourIdFor(route)
  // An area hidden from the navigation never starts its guide by itself ("?" still shows it).
  const layout = useNavLayout()
  const area = hiddenAreaOf(layout, route) === null ? startingArea(route) : null

  useEffect(() => {
    let alive = true
    void Promise.all([loadGuidesOn(local), loadSeen(local)]).then(([guidesOn, list]) => {
      if (!alive) return
      setOnState(guidesOn)
      setSeen(list)
    })
    return () => {
      alive = false
    }
  }, [local])

  useEffect(() => {
    if (openingShown) return
    let alive = true
    void loadOpening(local).then((due) => {
      if (alive) setOpeningDue(due)
    })
    return () => {
      alive = false
    }
  }, [local, openingShown])

  // The area on screen when the guides were reset: its guide waits for the next visit, rather
  // than starting under the person's hand right after the click.
  const [quiet, setQuiet] = useState<TourId | null>(null)
  const [quietOn, setQuietOn] = useState(area)
  if (quietOn !== area) {
    setQuietOn(area)
    setQuiet(null)
  }

  const show = useCallback((id: TourId, opener: HTMLElement | null = null, auto = false) => {
    nextKey.current += 1
    setRunning({ id, key: nextKey.current, opener, auto })
  }, [])

  // Seen as soon as it ends, however it ends; written to the device in the background.
  const finish = useCallback(
    (id: TourId) => {
      setRunning(null)
      setSeen((list) => withSeen(list ?? [], id))
      void markSeen(local, id).catch(() => undefined)
    },
    [local],
  )

  // Starts by itself on the first visit to an area, once the screen has drawn its first part and
  // nothing else is over it; leaving the area before that cancels it.
  useEffect(() => {
    if (area === null || area === quiet) return
    if (
      !mayStart({
        guidesOn: on,
        openingShown: openingShown || openingDue !== false,
        seen,
        area,
        running: running !== null,
      })
    )
      return
    const first = firstTarget(tourOf(area).steps)
    const began = Date.now()
    let readySince: number | null = null
    let timer = 0
    const check = () => {
      const now = Date.now()
      const drawn = first === null || findTarget(first) !== null || now - began > GIVE_UP_MS
      if (drawn && screenFree(readScreen(document))) {
        readySince ??= now
        if (now - readySince >= SETTLE_MS) {
          show(area, null, true)
          return
        }
      } else {
        readySince = null
      }
      timer = window.setTimeout(check, POLL_MS)
    }
    timer = window.setTimeout(check, POLL_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [area, on, openingDue, openingShown, quiet, running, seen, show])

  const setOn = useCallback(
    async (next: boolean) => {
      try {
        if (next) await local.delete(GUIDES_KEY)
        else await local.set(GUIDES_KEY, 'off')
      } catch {
        return false
      }
      setOnState(next)
      if (!next) setRunning(null)
      return true
    },
    [local],
  )

  const resetSeen = useCallback(async () => {
    try {
      await clearSeen(local)
    } catch {
      return false
    }
    setQuiet(area)
    setSeen([])
    return true
  }, [area, local])

  const showHere = useCallback(
    (opener?: HTMLElement) => {
      show(here, opener ?? null)
    },
    [here, show],
  )

  // "Mostrar o guia desta tela", in the palette while guides are on.
  useLayoutEffect(
    () =>
      registerCommands([
        {
          id: 'help.guide',
          title: guidesStrings.command,
          group: strings.commands.groups.help,
          keywords: guidesStrings.commandKeywords,
          run: () => {
            showHere()
          },
          when: () => on === true,
        },
      ]),
    [on, showHere],
  )

  const controls = useMemo(
    () => ({ on, setOn, resetSeen, showHere }),
    [on, resetSeen, setOn, showHere],
  )

  return (
    <GuidesContext.Provider value={controls}>
      {children}
      {running === null ? null : (
        <Suspense fallback={null}>
          <Tour
            key={running.key}
            tour={tourOf(running.id, layout.hidden)}
            here={here}
            opener={running.opener}
            onEnd={() => {
              finish(running.id)
            }}
            onBusyScreen={
              running.auto
                ? () => {
                    // Not seen: it waits for the screen to be free again, then starts.
                    setRunning((now) => (now?.key === running.key ? null : now))
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </GuidesContext.Provider>
  )
}

/** "?" in the top bar: the guide of the screen, again. Not there while guides are off. */
export function GuideButton() {
  const { on, showHere } = useGuides()
  if (on !== true) return null
  return (
    <IconButton
      className="app-guide-button"
      label={guidesStrings.help}
      icon={<CircleHelp />}
      ground="frame"
      aria-haspopup="dialog"
      data-tour="help"
      onClick={(event) => {
        showHere(event.currentTarget)
      }}
    />
  )
}

/** Configurações › Acessibilidade › Guias: the switch, and every guide from the start again. */
export function GuidesSettingsSlot() {
  const { on, setOn, resetSeen } = useGuides()
  const text = guidesStrings.settings
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="guides-settings">
      <Switch
        checked={on === true}
        disabled={on === null}
        onCheckedChange={(next) => {
          setStatus(null)
          void setOn(next).then((saved) => {
            if (!saved) setStatus({ ok: false, message: text.failed })
          })
        }}
        label={text.switch}
        description={on === false ? text.off : text.on}
      />
      <div className="guides-settings-again">
        <Button
          size="sm"
          busy={busy}
          onClick={() => {
            setBusy(true)
            setStatus(null)
            void resetSeen().then((saved) => {
              setBusy(false)
              setStatus(
                saved ? { ok: true, message: text.againDone } : { ok: false, message: text.failed },
              )
            })
          }}
        >
          {text.again}
        </Button>
        <p
          className="guides-settings-status"
          role="status"
          data-failed={status?.ok === false ? '' : undefined}
        >
          {status?.message ?? ''}
        </p>
      </div>
    </div>
  )
}
