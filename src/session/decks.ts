import { useCallback, useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { affectsDecks, type DeckDetail, type DeckLibrary, type VaultIndex } from '@/vault'
import { useIndexData, type Measured } from './react'

// The flashcard packs of the open vault, for the library and study screens: read from the index
// again when anything under flashcards/ changes (a card reviewed changes its deck.md's entry), and
// as the clock moves (cards fall due).

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
/** Cards fall due with the clock: the packs are read again this often. */
const CLOCK_REFRESH_MS = 60_000

function useClock(): { tick: number; refresh: () => void } {
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => {
    setTick((value) => value + 1)
  }, [])
  useEffect(() => {
    const timer = setInterval(refresh, CLOCK_REFRESH_MS)
    return () => {
      clearInterval(timer)
    }
  }, [refresh])
  return { tick, refresh }
}

/** Every pack and category, with today's counts; `refresh` reads them again now. */
export function useDeckLibrary(): { library: Measured<DeckLibrary>; refresh: () => void } {
  const { tick, refresh } = useClock()
  // A new reader for each `tick`: useIndexData reads the index again when its reader changes.
  const read = useMemo(
    () => (index: VaultIndex) => index.decks(new Date().toISOString(), timeZone()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick],
  )
  return { library: useIndexData(read, affectsDecks), refresh }
}

/** One pack (by its folder) with every card; null when no pack is there. */
export function useDeck(dir: VaultPath): {
  deck: Measured<DeckDetail | null>
  refresh: () => void
} {
  const { tick, refresh } = useClock()
  const read = useMemo(
    () => (index: VaultIndex) => index.deck(dir, new Date().toISOString(), timeZone()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dir, tick],
  )
  return { deck: useIndexData(read, affectsDecks), refresh }
}
