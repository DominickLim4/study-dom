import { useCallback, useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import {
  affectsDecks,
  readDeckMedia,
  type DeckDetail,
  type DeckLibrary,
  type DeckMediaProblem,
  type VaultIndex,
} from '@/vault'
import { useIndexData, useOpenVault, type Measured } from './react'

// The flashcard packs of the open vault, for the library and study screens: read from the index
// again when anything under flashcards/ changes (a card reviewed changes its deck.md's entry), and
// as the clock moves (cards fall due); and their images, checked, for an <img>.
//
// Imported as '@/session/decks' from code loaded on demand only (the flashcard and review
// screens): the checks of a pack's media then stay out of the first load.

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

/** An image of a pack ready for an <img>: an object URL of its checked bytes, or its problem. */
export type DeckImage =
  | { status: 'loading' }
  | { status: 'ready'; url: string; type: string }
  | { status: 'problem'; problem: DeckMediaProblem }
  | { status: 'error' }

/**
 * The image `ref` names in the pack (or note folder) `dir`, read with every check of
 * readDeckMedia and handed over as an object URL for an <img> element (never as markup: an SVG
 * shown this way runs no script). The URL is revoked when the image changes or the screen leaves.
 * `version` reads the file again when it changes (a new image under the same name).
 */
export function useDeckImage(dir: VaultPath, ref: string | null, version?: unknown): DeckImage {
  const vault = useOpenVault()
  const [image, setImage] = useState<{ key: string; value: DeckImage } | null>(null)
  const key = `${dir}\n${ref ?? ''}\n${String(version)}`

  useEffect(() => {
    if (ref === null) return
    let current = true
    let url: string | null = null
    readDeckMedia(vault.fs, dir, ref).then(
      (read) => {
        if (!current) return
        if ('problem' in read) {
          setImage({ key, value: { status: 'problem', problem: read.problem } })
          return
        }
        // A copy into a fresh buffer: Blob wants an ArrayBuffer, not a view of a shared one.
        const bytes = new Uint8Array(read.file.bytes)
        url = URL.createObjectURL(new Blob([bytes], { type: read.file.type }))
        setImage({ key, value: { status: 'ready', url, type: read.file.type } })
      },
      () => {
        if (current) setImage({ key, value: { status: 'error' } })
      },
    )
    return () => {
      current = false
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [vault, dir, ref, key])

  if (ref === null) return { status: 'loading' }
  return image?.key === key ? image.value : { status: 'loading' }
}
