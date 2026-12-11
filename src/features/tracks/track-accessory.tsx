import { useEffect, useState } from 'react'
import type { NoteAccessoryProps } from '@/kernel'
import { useTracksServices } from './context'

// What Roadmaps puts above a roadmap's note in the notes (the slot of note accessories, key
// 'track'): its bar, with its progress and the way to its map in the note's pane, whose code
// arrives on the first roadmap's note shown. Light: the module's definition holds it.

type Bar = (typeof import('./area'))['TrackBar']

let loaded: Bar | null = null
let loading: Promise<Bar> | null = null

/** The bar's code, kept once it arrived; a failed load is forgotten, so the next note tries again. */
function loadBar(): Promise<Bar> {
  loading ??= import('./area').then(
    (module) => {
      loaded = module.TrackBar
      return module.TrackBar
    },
    (error: unknown) => {
      loading = null
      throw error
    },
  )
  return loading
}

/** A roadmap's bar in the notes editor, above its text, once its code is here. */
export function TrackAccessory({ path, placement }: NoteAccessoryProps) {
  const services = useTracksServices()
  const [TrackBar, setTrackBar] = useState<Bar | null>(() => loaded)
  useEffect(() => {
    if (TrackBar !== null) return undefined
    let current = true
    loadBar().then(
      (bar) => {
        if (current) setTrackBar(() => bar)
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [TrackBar])
  if (TrackBar === null) return null
  return <TrackBar path={path} placement={placement} services={services} />
}
