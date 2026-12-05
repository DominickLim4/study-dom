import type { LocalStore, VaultPath } from '@/platform/types'
import type { ActivityInput, LessonDoneInput, RecordResult } from '@/vault'

/** What the courses screens and activities need from the app around them; one per open vault. */
export interface CoursesServices {
  vaultId: string
  /** Device state (exercise code, pasted drafts): never in the vault. */
  local: LocalStore
  /** Writes an answer or a run to the event log, through the device's outbox. */
  recordActivity: (input: ActivityInput) => Promise<RecordResult>
  /** Writes a finished lesson to the event log, through the device's outbox. */
  recordLessonDone: (input: LessonDoneInput) => Promise<RecordResult>
  announce: (message: string, tone?: 'positive' | 'negative') => void
  courseHref: (dir: VaultPath) => string
  /** Shows a course in the pane of the caller (or beside it). */
  openCourse: (dir: VaultPath, beside?: boolean) => void
  /** The course screen at a lesson (its outline target). */
  lessonHref: (dir: VaultPath, target: string) => string
  /** Shows a lesson on its course's screen, in the pane of the caller (or beside it). */
  readLesson: (dir: VaultPath, target: string, beside?: boolean) => void
  /** Opens a lesson's (or course.md's) text in the notes editor, as it works for any note. */
  editLesson: (path: VaultPath, beside?: boolean) => void
  /** Opens the note a link between notes in an activity's text points to, from note `from`. */
  openLink: (target: string, from: VaultPath, beside: boolean) => void
  /** Mod+Enter as the app shows it ('⌘↵'), for the exercise's run hint. */
  runShortcut: { label: string; aria: string }
}
