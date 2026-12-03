import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { DEFAULT_READING } from '@/features/settings/reading'
import { createReadingState, type ReadingSnapshot, type ReadingState } from './reading-state'

/** For callers that do not load the device preferences (tests, development pages): the defaults. */
const fixedDefault = createReadingState(
  {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  DEFAULT_READING,
  null,
  () => undefined,
)

const ReadingContext = createContext<ReadingState>(fixedDefault)

export function ReadingProvider({
  state,
  children,
}: {
  state: ReadingState | undefined
  children: ReactNode
}) {
  return <ReadingContext value={state ?? fixedDefault}>{children}</ReadingContext>
}

export function useReadingState(): ReadingState {
  return useContext(ReadingContext)
}

export function useReading(): ReadingSnapshot {
  const state = useReadingState()
  return useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
}
