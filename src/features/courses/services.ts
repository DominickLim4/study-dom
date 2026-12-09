import type { LocalStore, VaultPath } from '@/platform/types'
import type {
  ActivityInput,
  LessonDoneInput,
  MarkChangeEvent,
  MarkChangeInput,
  MarkEvent,
  MarkInput,
  RecordResult,
} from '@/vault'

/** What the palette can ask of the highlighter of a lesson on screen. */
export interface LessonMarksCommands {
  /** Marks the text selected in the lesson (or the one last selected there); false without one. */
  markSelection: () => boolean
  /** Opens the comment box for the selected text; false without a selection. */
  commentSelection: () => boolean
  /** Opens the list of the lesson's marks. */
  showList: () => void
  hasSelection: () => boolean
}

/** The highlighters of the lessons on screen, by lesson path (for the palette's commands). */
export interface LessonMarksRegistry {
  set: (path: VaultPath, commands: LessonMarksCommands | null) => void
  get: (path: VaultPath) => LessonMarksCommands | null
}

/** What the courses screens and activities need from the app around them; one per open vault. */
export interface CoursesServices {
  vaultId: string
  /** Device state (exercise code, pasted drafts): never in the vault. */
  local: LocalStore
  /** Writes an answer or a run to the event log, through the device's outbox. */
  recordActivity: (input: ActivityInput) => Promise<RecordResult>
  /** Writes a finished lesson to the event log, through the device's outbox. */
  recordLessonDone: (input: LessonDoneInput) => Promise<RecordResult>
  /**
   * Writes a highlighter mark to the event log, through the device's outbox; `made` gets the
   * event as soon as it exists (before it is written), so the screen can show it at once.
   */
  recordMark: (input: MarkInput, made: (event: MarkEvent) => void) => Promise<RecordResult>
  /** The highlighters of the lessons on screen, so the palette reaches the focused one. */
  lessonMarks: LessonMarksRegistry
  /** Writes a change to a mark (colour, comment, removed), as recordMark writes a mark. */
  recordMarkChange: (
    input: MarkChangeInput,
    made: (event: MarkChangeEvent) => void,
  ) => Promise<RecordResult>
  /**
   * Says something to a screen reader and on screen; with `action`, a button beside it (the app's
   * "Desfazer").
   */
  announce: (
    message: string,
    tone?: 'positive' | 'negative',
    options?: { action?: { label: string; run: () => void } },
  ) => void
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
  /**
   * Asks to move the course in `dir` to the trash (its confirmation opens). `opener` is the control
   * that asked, for focus to return to it (a click does not focus a button in WebKit).
   */
  askTrashCourse: (dir: VaultPath, opener?: Element | null) => void
  /**
   * Moves the whole course folder to the vault's trash, as deleting a folder from the notes does:
   * unsaved text of its lessons is saved first (or nothing moves), its panes and tabs close, and
   * the report offers "Desfazer". `title` names it in the report.
   */
  trashCourse: (dir: VaultPath, title: string) => Promise<TrashCourseOutcome>
}

/** How moving a course to the trash ended; nothing moved unless `ok`. */
export type TrashCourseOutcome =
  { ok: true } | { ok: false; reason: 'unsaved' | 'not-found' | 'failed' }
