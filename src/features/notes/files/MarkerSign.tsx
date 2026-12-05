import { Pin } from 'lucide-react'
import type { Importance, NoteMarker } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import './marker.css'

const text = notesStrings.files.marker

/**
 * Each level has its own shape and hue, so it reads without colour: alta a triangle that points up
 * (red), média a diamond (orange), baixa a dot (blue). Pinned is a pin.
 */
const SHAPES: Record<Importance, string> = {
  alta: 'M6 1.2 11.2 10.4H.8Z',
  media: 'M6 .8 11.2 6 6 11.2.8 6Z',
  baixa: 'M6 2.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8Z',
}

/** The sign of one importance level, drawn at the size of the text around it. */
export function ImportanceShape({ level }: { level: Importance }) {
  return (
    <svg
      className="marker-shape"
      data-level={level}
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
      focusable="false"
    >
      <path d={SHAPES[level]} />
    </svg>
  )
}

export function PinShape() {
  return <Pin className="marker-pin" aria-hidden="true" focusable="false" />
}

/** The words for a marker: "Importância alta, fixada". */
export function markerLabel(marker: NoteMarker): string {
  const parts: string[] = []
  if (marker.importance !== null) parts.push(text.level[marker.importance])
  if (marker.pinned) parts.push(parts.length === 0 ? text.pinned : text.pinned.toLowerCase())
  return parts.join(', ')
}

/**
 * A note's marker as signs; the words are there for assistive technology (and as the tooltip),
 * or shown beside the signs with `labelled`. Nothing for a note without one.
 */
export function MarkerSign({
  marker,
  labelled = false,
  pin = true,
}: {
  marker: NoteMarker | undefined
  labelled?: boolean
  /** Whether to draw the pin (left out where every note shown is pinned). */
  pin?: boolean
}) {
  if (marker === undefined || (marker.importance === null && !marker.pinned)) return null
  const label = markerLabel(marker)
  return (
    <span
      className="marker"
      title={labelled ? undefined : label}
      data-labelled={labelled || undefined}
    >
      {marker.importance === null ? null : <ImportanceShape level={marker.importance} />}
      {marker.pinned && pin ? <PinShape /> : null}
      {labelled ? (
        <span className="marker-text">{label}</span>
      ) : (
        <span className="ui-visually-hidden">{`, ${label}`}</span>
      )}
    </span>
  )
}
