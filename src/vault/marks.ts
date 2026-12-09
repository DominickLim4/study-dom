import type { LogEvent, MarkAnchor, MarkChangeEvent, MarkEvent } from '@/vault/log/events'

// Highlighter marks on a lesson's text, as plain functions. A mark lives in the event log (a
// `mark` event and its `mark-change` events), never in the lesson: its place is the passage it
// quotes, with a little of the text around it and the offset where it began, and it is found again
// in the text as it is now each time the lesson is drawn. A mark whose passage cannot be found is
// kept and shown as "sem lugar", never dropped.

/** Bounds on a highlighter mark of a lesson (the log checks them on every line). */
export const MARK_LIMITS = {
  /** The passage marked, in characters of the lesson's text as read. */
  quote: 3000,
  /** The text kept before and after it, to find it again. */
  context: 32,
  /** A comment, plain text. */
  comment: 2000,
} as const

/** The highlighter's colours, in the order offered; the first stands in for an unknown one. */
export const MARK_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const
export type MarkColor = (typeof MARK_COLORS)[number]

export function isMarkColor(value: string): value is MarkColor {
  return (MARK_COLORS as readonly string[]).includes(value)
}

/** A colour this version draws: a name from a newer version is drawn in the first colour. */
export function markColorOf(value: string): MarkColor {
  return isMarkColor(value) ? value : MARK_COLORS[0]
}

/** A mark as it stands after all its changes. */
export interface LessonMark {
  /** The id of its `mark` event. */
  id: string
  lesson: string
  course: string
  anchor: MarkAnchor
  /** As written; draw it with markColorOf. */
  color: string
  comment: string | null
  /** When it was made, as the event says (ISO). */
  at: string
}

export interface TextRange {
  start: number
  end: number
}

// ---- where a mark is ---------------------------------------------------------------------------

/** The anchor of the passage [start, end) of `text`. */
export function anchorAt(text: string, start: number, end: number): MarkAnchor {
  const context = MARK_LIMITS.context
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - context), start),
    suffix: text.slice(end, end + context),
    start,
  }
}

const SPACE = /\s/u

/** The range without the white space at its edges; null when nothing else is in it. */
export function trimRange(text: string, start: number, end: number): TextRange | null {
  let from = Math.max(0, start)
  let to = Math.min(text.length, end)
  while (from < to && SPACE.test(text.charAt(from))) from++
  while (to > from && SPACE.test(text.charAt(to - 1))) to--
  return from < to ? { start: from, end: to } : null
}

/** Characters `a` ends with that `b` also ends with. */
function sharedEnd(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
  return n
}

/** Characters `a` starts with that `b` also starts with. */
function sharedStart(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

/** How well the text around [start, end) agrees with the anchor's context, in characters. */
function contextScore(text: string, start: number, end: number, anchor: MarkAnchor): number {
  const before = text.slice(Math.max(0, start - anchor.prefix.length), start)
  const after = text.slice(end, end + anchor.suffix.length)
  return sharedEnd(anchor.prefix, before) + sharedStart(anchor.suffix, after)
}

/** Every start of `needle` in `text`, at most `limit` of them. */
function occurrences(text: string, needle: string, limit = 500): number[] {
  const found: number[] = []
  if (needle === '') return found
  for (let at = text.indexOf(needle); at !== -1 && found.length < limit;) {
    found.push(at)
    at = text.indexOf(needle, at + 1)
  }
  return found
}

/** 1 for equal strings, toward 0 as they differ (Levenshtein distance over the longer length). */
function similarity(a: string, b: string): number {
  if (a === b) return 1
  const longer = Math.max(a.length, b.length)
  if (longer === 0) return 1
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost)
    }
    row = next
  }
  return 1 - (row[b.length] ?? longer) / longer
}

/** A passage this short is only ever found as written. */
const FUZZY_MIN = 12
/** How much of the passage must still be there, as similarity (see similarity). */
const FUZZY_THRESHOLD = 0.7
/** Longer passages are compared by their ends only: a full comparison would cost too much. */
const FUZZY_COMPARE_MAX = 1200

/**
 * Where the anchor's passage is in `text` now, or null when it is not there any more.
 *
 * - Written as it was: among the places it occurs, the one whose surroundings agree most with the
 *   anchor's context, then the one nearest where it began (repeated text is told apart this way).
 * - Edited inside (a word fixed, added or changed): a range that starts where the passage's first
 *   words (or the text before it) are and ends where its last words (or the text after it) are,
 *   about as long as it was, and still mostly the same text.
 */
export function findAnchor(text: string, anchor: MarkAnchor): TextRange | null {
  const { exact } = anchor
  const length = exact.length
  let best: { start: number; score: number; distance: number } | null = null
  for (const start of occurrences(text, exact)) {
    const score = contextScore(text, start, start + length, anchor)
    const distance = Math.abs(start - anchor.start)
    if (best === null || score > best.score || (score === best.score && distance < best.distance)) {
      best = { start, score, distance }
    }
  }
  if (best !== null) return { start: best.start, end: best.start + length }
  if (length < FUZZY_MIN) return null
  return findEdited(text, anchor)
}

function findEdited(text: string, anchor: MarkAnchor): TextRange | null {
  const { exact } = anchor
  const length = exact.length
  const side = Math.max(4, Math.min(32, Math.floor(length / 4)))
  const starts = new Set<number>(occurrences(text, exact.slice(0, side), 50))
  if (anchor.prefix.length >= 8) {
    for (const at of occurrences(text, anchor.prefix, 50)) starts.add(at + anchor.prefix.length)
  }
  const ends = new Set<number>(occurrences(text, exact.slice(-side), 50).map((at) => at + side))
  if (anchor.suffix.length >= 8) {
    for (const at of occurrences(text, anchor.suffix, 50)) ends.add(at)
  }
  const shortest = Math.floor(length * 0.6)
  const longest = Math.ceil(length * 1.5)
  let best: { range: TextRange; similarity: number; distance: number } | null = null
  for (const start of starts) {
    for (const end of ends) {
      const span = end - start
      if (span < shortest || span > longest) continue
      const found = text.slice(start, end)
      const alike =
        length <= FUZZY_COMPARE_MAX
          ? similarity(found, exact)
          : Math.min(
              similarity(found.slice(0, 200), exact.slice(0, 200)),
              similarity(found.slice(-200), exact.slice(-200)),
            )
      if (alike < FUZZY_THRESHOLD) continue
      const distance = Math.abs(start - anchor.start)
      if (
        best === null ||
        alike > best.similarity ||
        (alike === best.similarity && distance < best.distance)
      ) {
        best = { range: { start, end }, similarity: alike, distance }
      }
    }
  }
  return best?.range ?? null
}

// ---- what the log says ---------------------------------------------------------------------------

function later(a: { at: string; id: string }, b: { at: string; id: string }): boolean {
  if (a.at !== b.at) return a.at > b.at
  return a.id > b.id
}

interface Stamp {
  at: string
  id: string
}

/**
 * The marks of `lesson` that are not removed, oldest first, from the log's events (any order,
 * copies allowed). A mark starts as its `mark` event says; each field (colour, comment, removed)
 * then takes its last change by time and then id, so two computers that changed a mark offline
 * agree once both logs are read. Changes are ordered only among themselves: one whose time sorts
 * before its mark's (a clock behind, the same instant) still applies. A change to a mark whose
 * `mark` event is not there (yet) changes nothing.
 */
export function lessonMarks(events: readonly LogEvent[], lesson: string): LessonMark[] {
  const made = new Map<string, MarkEvent>()
  const changes: MarkChangeEvent[] = []
  for (const event of events) {
    if (event.type === 'mark') {
      if (event.lesson === lesson && !made.has(event.id)) made.set(event.id, event)
    } else if (event.type === 'mark-change' && event.lesson === lesson) {
      changes.push(event)
    }
  }
  const states = new Map<
    string,
    {
      mark: LessonMark
      removed: boolean
      /** The change each field took its value from; null while it is the mark's own. */
      stamps: { color: Stamp | null; comment: Stamp | null; removed: Stamp | null }
    }
  >()
  for (const event of made.values()) {
    states.set(event.id, {
      mark: {
        id: event.id,
        lesson: event.lesson,
        course: event.course,
        anchor: event.anchor,
        color: event.color,
        comment: event.comment ?? null,
        at: event.at,
      },
      removed: false,
      stamps: { color: null, comment: null, removed: null },
    })
  }
  const seen = new Set<string>()
  for (const change of changes) {
    if (seen.has(change.id)) continue
    seen.add(change.id)
    const state = states.get(change.mark)
    if (state === undefined) continue
    const stamp = { at: change.at, id: change.id }
    const newer = (previous: Stamp | null) => previous === null || later(stamp, previous)
    if (change.color !== undefined && newer(state.stamps.color)) {
      state.mark.color = change.color
      state.stamps.color = stamp
    }
    if (change.comment !== undefined && newer(state.stamps.comment)) {
      state.mark.comment = change.comment
      state.stamps.comment = stamp
    }
    if (change.removed !== undefined && newer(state.stamps.removed)) {
      state.removed = change.removed
      state.stamps.removed = stamp
    }
  }
  return [...states.values()]
    .filter((state) => !state.removed)
    .map((state) => state.mark)
    .sort((a, b) => (later(a, b) ? 1 : later(b, a) ? -1 : 0))
}

/** The mark events of `lesson` in the log: what the index hands the course screen. */
export function lessonMarkEvents(
  events: readonly LogEvent[],
  lesson: string,
): (MarkEvent | MarkChangeEvent)[] {
  return events.filter(
    (event): event is MarkEvent | MarkChangeEvent =>
      (event.type === 'mark' || event.type === 'mark-change') && event.lesson === lesson,
  )
}

// ---- drawing ------------------------------------------------------------------------------------

/** A mark found in the text, to be drawn. */
export interface PlacedMark extends TextRange {
  key: string
  color: string
}

/** A stretch of text drawn in one colour: the mark on top (`key`) and every mark under it. */
export interface PaintedRun extends TextRange {
  key: string
  keys: string[]
  color: string
}

/**
 * The runs to draw for marks that may overlap, given oldest first: where marks overlap, the newest
 * is drawn on top and every one stays reachable (each keeps its own handle). Runs are in text
 * order and never overlap; neighbouring runs of the same top mark are joined.
 */
export function paintMarks(marks: readonly PlacedMark[]): PaintedRun[] {
  const edges = [...new Set(marks.flatMap((mark) => [mark.start, mark.end]))].sort((a, b) => a - b)
  const runs: PaintedRun[] = []
  for (let index = 0; index + 1 < edges.length; index++) {
    const start = edges[index] ?? 0
    const end = edges[index + 1] ?? 0
    const under = marks.filter((mark) => mark.start <= start && mark.end >= end)
    const top = under[under.length - 1]
    if (top === undefined) continue
    const previous = runs[runs.length - 1]
    const keys = under.map((mark) => mark.key)
    if (previous?.end === start && previous.key === top.key) {
      previous.end = end
      const order = marks.map((mark) => mark.key)
      previous.keys = order.filter((key) => previous.keys.includes(key) || keys.includes(key))
      continue
    }
    runs.push({ start, end, key: top.key, keys, color: top.color })
  }
  return runs
}
