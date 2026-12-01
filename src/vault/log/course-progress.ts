import type { LogEvent } from './events'

/** What the log says about one activity: every answer or run counts once, by event id. */
export interface ActivityProgress {
  attempts: number
  /** The last answer or run was right. */
  correct: boolean
  /** Some answer or run was right. */
  everCorrect: boolean
  lastAt: string
}

/** What the log says about lessons and activities, by the ids written in the files. */
export interface CourseProgress {
  /** Lessons marked as done: lesson id → the first time it was. */
  lessonsDone: Map<string, string>
  activities: Map<string, ActivityProgress>
}

/**
 * The lessons done and the activity results, from events already deduplicated and ordered (see
 * mergeEvents), so that rebuilding from the log always gives the same answer. Marking a lesson done
 * twice keeps the first time. Lessons and activities that share an id (a copied file) share their
 * progress.
 */
export function courseProgress(events: readonly LogEvent[]): CourseProgress {
  const progress: CourseProgress = { lessonsDone: new Map(), activities: new Map() }
  for (const event of events) {
    if (event.type === 'lesson-done') {
      if (!progress.lessonsDone.has(event.lesson)) progress.lessonsDone.set(event.lesson, event.at)
    } else if (event.type === 'activity') {
      const before = progress.activities.get(event.activity)
      progress.activities.set(event.activity, {
        attempts: (before?.attempts ?? 0) + 1,
        correct: event.correct,
        everCorrect: (before?.everCorrect ?? false) || event.correct,
        lastAt: event.at,
      })
    }
  }
  return progress
}
