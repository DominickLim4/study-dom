import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import {
  MARK_LIMITS,
  anchorAt,
  findAnchor,
  lessonMarks,
  markColorOf,
  paintMarks,
  pathKey,
  trimRange,
  type LessonMark,
  type LogEvent,
  type MarkChangeEvent,
  type MarkChangeInput,
  type MarkColor,
  type MarkEvent,
  type MarkRange,
  type RecordResult,
  type VaultIndex,
} from '@/vault'
import type { CoursesServices } from '@/features/courses/services'
import { marksStrings as words } from './strings'

// A lesson's highlighter, as state: the marks the log has for it (from the index, plus what this
// screen just recorded, so a mark shows at once), found again in the lesson's text as it is now,
// and what the reader draws for them. The reader (the notes') knows nothing of marks: it draws
// runs and handles and says what is selected and pointed at (LessonAnnotations).

/** What a reader draws and reports: the notes reader's annotations, by shape. */
export interface LessonAnnotations {
  runs: readonly {
    start: number
    end: number
    key: string
    keys: readonly string[]
    color: string
  }[]
  handles: readonly {
    key: string
    at: number
    color: string
    label: string
    comment: boolean
  }[]
  onText: (text: string) => void
  onSelection: (selection: LessonSelection | null) => void
  onAnnotation: (event: AnnotationEvent) => void
}

export interface LessonSelection {
  start: number
  end: number
  keyboard: boolean
  rect: () => DOMRect | null
}

export interface AnnotationEvent {
  kind: 'peek' | 'leave' | 'activate'
  key: string
  element: HTMLElement
  via: 'mouse' | 'touch' | 'keyboard'
}

/** A mark of the lesson and where it is in the text now (null: "sem lugar"). */
export interface ShownMark extends LessonMark {
  shade: MarkColor
  range: MarkRange | null
}

export interface LessonMarksState {
  /** The marks found in the text, in text order. */
  placed: ShownMark[]
  /** The marks whose passage is no longer in the text. */
  orphans: ShownMark[]
  byId: ReadonlyMap<string, ShownMark>
  /** The lesson's text as read is known (the marks are placed). */
  ready: boolean
  text: string
  runs: LessonAnnotations['runs']
  handles: LessonAnnotations['handles']
  /** The placed mark a selection lies wholly inside (the newest, if several). */
  markAround: (start: number, end: number) => ShownMark | null
  create: (start: number, end: number, color: MarkColor, comment?: string) => Promise<string | null>
  change: (input: Omit<MarkChangeInput, 'lesson'>) => Promise<boolean>
  /** Hand to the reader: its text as read. */
  onText: (text: string) => void
}

type MarkLogEvent = MarkEvent | MarkChangeEvent

const NONE: readonly MarkLogEvent[] = []

function sameEvents(a: readonly MarkLogEvent[], b: readonly MarkLogEvent[]): boolean {
  return a.length === b.length && a.every((event, index) => event.id === b[index]?.id)
}

export function useLessonMarks({
  lesson,
  course,
  path,
  services,
  say,
}: {
  /** The lesson's id (frontmatter); null: a lesson without ids carries no marks. */
  lesson: string | null
  /** The course's id. */
  course: string | null
  path: VaultPath
  services: CoursesServices
  /** Tells a screen reader, quietly (the layer's own live region). */
  say: (message: string) => void
}): LessonMarksState {
  const read = useCallback(
    (index: VaultIndex): Promise<readonly MarkLogEvent[]> =>
      lesson === null ? Promise.resolve([]) : index.marks(lesson),
    [lesson],
  )
  const key = pathKey(path)
  const affects = useCallback(
    (changed: VaultPath[]) => changed.some((item) => pathKey(item) === key),
    [key],
  )
  const indexed = useIndexData(read, affects)
  const [overlay, setOverlay] = useState<MarkLogEvent[]>([])
  const [text, setText] = useState<string | null>(null)
  const textRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    textRef.current = text
  })

  // The same array until the index answers anew (a loading state is a new object each render).
  const fromIndex: readonly MarkLogEvent[] = indexed.status === 'ready' ? indexed.value : NONE
  const marks = useMemo(() => {
    if (lesson === null) return []
    const events: LogEvent[] = [...fromIndex, ...overlay]
    return lessonMarks(events, lesson)
  }, [fromIndex, lesson, overlay])

  const shown = useMemo(() => {
    const all: ShownMark[] = marks.map((mark) => ({
      ...mark,
      shade: markColorOf(mark.color),
      range: text === null ? null : findAnchor(text, mark.anchor),
    }))
    const placed = all
      .filter((mark) => mark.range !== null)
      .sort((a, b) => (a.range?.start ?? 0) - (b.range?.start ?? 0))
    const orphans = text === null ? [] : all.filter((mark) => mark.range === null)
    return { all, placed, orphans, byId: new Map(all.map((mark) => [mark.id, mark])) }
  }, [marks, text])

  const runs = useMemo(() => {
    // Oldest first, so the newest is drawn on top where marks overlap.
    const placed = shown.all.flatMap((mark) =>
      mark.range === null ? [] : [{ ...mark.range, key: mark.id, color: mark.shade }],
    )
    return paintMarks(placed)
  }, [shown])
  const handles = useMemo(
    () =>
      shown.placed.map((mark) => ({
        key: mark.id,
        at: mark.range?.end ?? 0,
        color: mark.shade,
        label: words.handle(mark.shade, mark.comment !== null),
        comment: mark.comment !== null,
      })),
    [shown],
  )

  const markAround = useCallback(
    (start: number, end: number): ShownMark | null => {
      let found: ShownMark | null = null
      for (const mark of shown.all) {
        if (mark.range === null) continue
        // Newest last in `all`: the last one that holds the selection is the one on top.
        if (mark.range.start <= start && end <= mark.range.end) found = mark
      }
      return found
    },
    [shown],
  )

  const settle = useCallback(
    (status: RecordResult['status'], made: MarkLogEvent | null) => {
      if (status === 'failed') {
        if (made !== null) setOverlay((events) => events.filter((event) => event.id !== made.id))
        services.announce(words.failed, 'negative')
        return false
      }
      if (status === 'queued') services.announce(words.queued)
      return true
    },
    [services],
  )

  const create = useCallback(
    async (start: number, end: number, color: MarkColor, comment?: string) => {
      const current = textRef.current
      if (current === null || lesson === null || course === null) return null
      const range = trimRange(current, start, end)
      if (range === null) {
        say(words.nothingSelected)
        return null
      }
      if (range.end - range.start > MARK_LIMITS.quote) {
        services.announce(words.tooLong(MARK_LIMITS.quote), 'negative')
        return null
      }
      let made: MarkEvent | null = null
      const note = comment?.trim().slice(0, MARK_LIMITS.comment)
      try {
        const result = await services.recordMark(
          {
            lesson,
            course,
            anchor: anchorAt(current, range.start, range.end),
            color,
            ...(note === undefined || note === '' ? {} : { comment: note }),
          },
          (event) => {
            made = event
            setOverlay((events) => [...events, event])
          },
        )
        const id = (made as MarkEvent | null)?.id ?? null
        return settle(result.status, made) ? id : null
      } catch {
        settle('failed', made)
        return null
      }
    },
    [course, lesson, say, services, settle],
  )

  const change = useCallback(
    async (input: Omit<MarkChangeInput, 'lesson'>) => {
      if (lesson === null) return false
      let made: MarkChangeEvent | null = null
      try {
        const result = await services.recordMarkChange({ ...input, lesson }, (event) => {
          made = event
          setOverlay((events) => [...events, event])
        })
        return settle(result.status, made)
      } catch {
        settle('failed', made)
        return false
      }
    },
    [lesson, services, settle],
  )

  // What the index already has needs no copy here; what it does not have yet stays.
  const [trimmedFor, setTrimmedFor] = useState<readonly MarkLogEvent[]>(fromIndex)
  if (trimmedFor !== fromIndex) {
    setTrimmedFor(fromIndex)
    const known = new Set(fromIndex.map((event) => event.id))
    const kept = overlay.filter((event) => !known.has(event.id))
    if (!sameEvents(kept, overlay)) setOverlay(kept)
  }

  const onText = useCallback((value: string) => {
    setText((previous) => (previous === value ? previous : value))
  }, [])

  return {
    placed: shown.placed,
    orphans: shown.orphans,
    byId: shown.byId,
    ready: text !== null,
    text: text ?? '',
    runs,
    handles,
    markAround,
    create,
    change,
    onText,
  }
}
