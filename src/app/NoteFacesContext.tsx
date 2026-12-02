import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import {
  DEFAULT_NOTE_FACES,
  createNoteFacesState,
  type NoteFaces,
  type NoteFacesState,
} from './note-faces'

/** For callers that do not load the device preferences (tests, development pages): the default. */
const fixedDefault = createNoteFacesState(
  {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  DEFAULT_NOTE_FACES,
  () => undefined,
)

const NoteFacesContext = createContext<NoteFacesState>(fixedDefault)

export function NoteFacesProvider({
  state,
  children,
}: {
  state: NoteFacesState | undefined
  children: ReactNode
}) {
  return <NoteFacesContext value={state ?? fixedDefault}>{children}</NoteFacesContext>
}

export function useNoteFacesState(): NoteFacesState {
  return useContext(NoteFacesContext)
}

export function useNoteFaces(): NoteFaces {
  const state = useNoteFacesState()
  return useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
}
