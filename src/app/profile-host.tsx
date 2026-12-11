import { UserRound } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react'
import type { ProfileServices } from '@/features/profile'
import type { LocalStore } from '@/platform/types'
import { useOpenVault } from '@/session'
import type { HistoryItem } from '@/vault'
import { Button, Spinner } from '@/ui'
import { registerCommands } from '@/kernel'
import { useLogVersion } from './events-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneActions } from './panes/pane-actions'
import { usePaneScope } from './panes/panes-host'
import { useReadingState } from './ReadingContext'
import { navigate, routeForFile, routeHref, routeOfPlace, type Route } from './router'
import { useAnnounce, useAnnouncementHold } from './shell/Announcer'
import { strings } from './strings'

// The profile for the whole app. Right after the first screen, a small module loads with the
// sidebar's chip (avatar, name, level) and the watcher that says a new level or badge in the status
// line; the profile screen itself loads on first use. The entry point is a component of its own so
// other places (a menu bar) can show it too.

type ChipModule = typeof import('@/features/profile/chip')
type ScreenModule = typeof import('@/features/profile')

let chipPromise: Promise<ChipModule> | null = null
let screenPromise: Promise<ScreenModule> | null = null

function loadChip(): Promise<ChipModule> {
  chipPromise ??= import('@/features/profile/chip').catch((error: unknown) => {
    chipPromise = null
    throw error
  })
  return chipPromise
}

export function loadProfileScreen(): Promise<ScreenModule> {
  screenPromise ??= import('@/features/profile').catch((error: unknown) => {
    screenPromise = null
    throw error
  })
  return screenPromise
}

interface ProfileHost {
  chip: ChipModule | null
  level: number | null
  /** Bumped each time there is something to celebrate. */
  celebration: number
  local: LocalStore
}

const ProfileHostContext = createContext<ProfileHost | null>(null)

const PROFILE_ROUTE: Route = { name: 'profile' }

export function ProfileHostProvider({
  local,
  children,
}: {
  local: LocalStore
  children: ReactNode
}) {
  const vault = useOpenVault()
  const announce = useAnnounce()
  const logVersion = useLogVersion()
  const [chip, setChip] = useState<ChipModule | null>(null)
  const [level, setLevel] = useState<number | null>(null)
  const [celebration, setCelebration] = useState(0)

  useEffect(() => {
    let current = true
    loadChip().then(
      (module) => {
        if (current) setChip(module)
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [])

  useLayoutEffect(
    () =>
      registerCommands([
        {
          id: 'nav.profile',
          title: strings.commands.goProfile,
          group: strings.commands.groups.navigation,
          keywords: ['perfil', 'pontos', 'conquistas', 'nivel', 'historico', 'estatisticas'],
          run: () => {
            navigate(PROFILE_ROUTE)
          },
        },
      ]),
    [],
  )

  // With celebrations turned off on this device, a new level or badge is simply there, unsaid.
  const reading = useReadingState()
  const celebrating = useCallback(() => reading.getSnapshot().prefs.celebrations, [reading])
  const sayCelebration = useCallback(
    (message: string) => {
      if (celebrating()) announce(message, 'positive', { wait: true })
    },
    [announce, celebrating],
  )
  // While the attention mode holds news, the chip's glow waits for the next break as well.
  const { holding, breaks } = useAnnouncementHold()
  const holdingNow = useRef(holding)
  const glowLater = useRef(false)
  const seenBreaks = useRef(breaks)
  const celebrate = useCallback(() => {
    if (!celebrating()) return
    if (holdingNow.current) glowLater.current = true
    else setCelebration((value) => value + 1)
  }, [celebrating])
  useEffect(() => {
    holdingNow.current = holding
    const broke = breaks !== seenBreaks.current
    seenBreaks.current = breaks
    if (!glowLater.current || (holding && !broke)) return
    glowLater.current = false
    setCelebration((value) => value + 1)
  }, [breaks, holding])

  const host = useMemo(
    () => ({ chip, level, celebration, local }),
    [chip, level, celebration, local],
  )
  const Watcher = chip?.CelebrationWatcher
  return (
    <ProfileHostContext value={host}>
      {children}
      {Watcher === undefined ? null : (
        <Watcher
          logVersion={logVersion}
          local={local}
          vaultId={vault.info.vaultId}
          announce={sayCelebration}
          onLevel={setLevel}
          onCelebrate={celebrate}
        />
      )}
    </ProfileHostContext>
  )
}

function useProfileHost(): ProfileHost {
  const host = useContext(ProfileHostContext)
  if (host === null) throw new Error('the profile needs a ProfileHostProvider above it')
  return host
}

/**
 * The way to the profile: avatar, name and level, as a row of the navigation. Until its module is
 * there, a plain "Perfil" row with a figure stands in.
 */
export function ProfileEntry({
  current,
  onNavigate,
}: {
  current: boolean
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const { chip, level, celebration } = useProfileHost()
  const href = routeHref(PROFILE_ROUTE)
  if (chip === null) {
    return (
      <a
        href={href}
        className="app-nav-item"
        aria-current={current ? 'page' : undefined}
        onClick={onNavigate}
      >
        <UserRound aria-hidden="true" />
        <span className="app-nav-label">{strings.nav.profile}</span>
      </a>
    )
  }
  const { ProfileChip } = chip
  return (
    <ProfileChip
      href={href}
      current={current}
      level={level}
      celebration={celebration}
      {...(onNavigate === undefined ? {} : { onNavigate })}
    />
  )
}

/** Where an item of the history opens: its note, problem, course, pack or post. */
export function historyRoute(item: HistoryItem): Route | null {
  const path = item.path
  if (path === undefined) return null
  switch (item.kind) {
    case 'problem': {
      const dir = path.slice(0, path.lastIndexOf('/'))
      return dir.split('/').length === 2 ? { name: 'problem', dir } : routeForFile(path)
    }
    case 'course': {
      const dir = path.endsWith('.md') ? path.slice(0, path.lastIndexOf('/')) : path
      return { name: 'course', dir }
    }
    case 'deck':
      return { name: 'deck', dir: path }
    case 'post':
      // Shown by the area that keeps blog/, as it shows a post.
      return routeOfPlace({ name: 'item', path })
    case 'card':
      return path.toLowerCase().endsWith('/deck.md')
        ? { name: 'deck', dir: path.slice(0, path.lastIndexOf('/')) }
        : routeForFile(path)
    default:
      return routeForFile(path)
  }
}

const REVEALED_KEY = (vaultId: string) => `profile-revealed:${vaultId}`

/** The profile screen in a pane; its links open in the pane, or beside it with the modifier. */
export function ProfileRoute({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const { local } = useProfileHost()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const logVersion = useLogVersion()
  const pane = usePaneScope()
  const panes = usePaneActions()
  const [module, setModule] = useState<ScreenModule | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    loadProfileScreen().then(
      (loaded) => {
        if (current) setModule(loaded)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  const vaultId = vault.info.vaultId
  const revealed = useMemo(
    () => ({
      read: () => local.get<unknown>(REVEALED_KEY(vaultId)),
      write: (value: unknown) => local.set(REVEALED_KEY(vaultId), value),
    }),
    [local, vaultId],
  )
  const services = useMemo<ProfileServices>(
    () => ({
      logVersion,
      itemHref: (item) => {
        const route = historyRoute(item)
        return route === null ? null : routeHref(route)
      },
      openItem: (item, beside) => {
        const route = historyRoute(item)
        if (route === null) return
        if (beside) void panes.openBeside(route)
        else pane.navigate(route)
      },
      announce,
      revealed,
    }),
    [announce, logVersion, pane, panes, revealed],
  )

  if (module === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.nav.profile}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.profile.loadFailed}</p>
              <OfflineHint
                onOnline={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.profile.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  const { ProfileScreen } = module
  return <ProfileScreen headingRef={headingRef} services={services} />
}
