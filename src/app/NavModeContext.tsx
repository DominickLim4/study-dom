import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { createNavModeState, type NavMode, type NavModeState } from './shell/nav-mode'

/** For callers that do not load the device preferences (tests, development pages): the sidebar. */
const fixedSidebar = createNavModeState(
  {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  'sidebar',
)

const NavModeContext = createContext<NavModeState>(fixedSidebar)

export function NavModeProvider({
  state,
  children,
}: {
  state: NavModeState | undefined
  children: ReactNode
}) {
  return <NavModeContext value={state ?? fixedSidebar}>{children}</NavModeContext>
}

export function useNavModeState(): NavModeState {
  return useContext(NavModeContext)
}

export function useNavMode(): NavMode {
  const state = useNavModeState()
  return useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
}
