import type { HistoryPage, ProfileSummary } from '@/vault/profile/summary'
import type { Stat, VaultFsErrorCode, VaultPath } from '@/platform/types'
import type { ActivityKind } from '@/vault/activity-format'
import type { DeckColor, DeckIssue, DeckMedia } from '@/vault/deck-format'
import type { FolderAppearance } from '@/vault/folder-appearance'
import type { NoteMarker } from '@/vault/note-marker'
import type { MarkChangeEvent, MarkEvent, ReviewRating } from '@/vault/log/events'
import type { CourseIssue, LessonIssue } from '@/vault/course-format'
import type { CourseMediaProblem } from '@/vault/course-media'
import type { StudySummary } from '@/vault/activity-summary'
import type { ReviewMemory, ReviewQueue } from '@/vault/review-format'
import type { ProblemProgress } from '@/vault/log/progress'
import type { PatternReport } from '@/vault/patterns'
import type { Difficulty, ProblemIssue, SolutionFile } from '@/vault/problems'
import type { ParsedTask } from '@/vault/tasks'
import type { RoadmapNodeStatus } from '@/vault/roadmap-progress'
import type { HealthReport } from '@/vault/health'
import type { ReadingFacts } from '@/vault/readings'

/**
 * A file or folder of the vault as listed; `.studydom/`, folder placeholders and folder appearance
 * files are left out.
 */
export interface TreeEntry {
  path: VaultPath
  kind: 'file' | 'dir'
  size: number
  mtime: number
  /**
   * A folder's icon and colour, from its `.folder.json` (see folder-appearance.ts); absent when it
   * has none, it cannot be read, or it says nothing this version knows.
   */
  appearance?: FolderAppearance
}

/** A span of a string: `text.slice(start, end)`. */
export interface TextRange {
  start: number
  end: number
}

/**
 * Why a note's content is missing from the index, or only partly there. A note with an issue still
 * appears in the tree and in `notes()`.
 * - unreadable: reading failed (not UTF-8 text, storage error); tried again at every open;
 * - too-large: above MAX_INDEXED_BYTES, so it was not read: no tags, headings, links or text;
 * - frontmatter: the frontmatter is not a valid YAML mapping; the body is indexed anyway.
 */
export interface NoteIssue {
  code: 'unreadable' | 'too-large' | 'frontmatter'
  message: string
}

export interface NoteHeading {
  level: number
  text: string
}

export interface NoteLink {
  target: string
  heading?: string
  embed: boolean
  /** The file the link points to now, by the vault's link rule; null when nothing matches. */
  resolved: VaultPath | null
  /** More than one file matches; `resolved` is the one the rule picks. */
  ambiguous: boolean
}

export interface NoteMeta {
  path: VaultPath
  /** The file name without '.md'. */
  title: string
  id?: string
  created?: string
  /** Its importance marker (`marker: alta`; see note-marker.ts); absent when it has none. */
  marker?: NoteMarker
  mtime: number
  size: number
  /** Frontmatter tags, then inline #tags, without '#', first spelling of each kept. */
  tags: string[]
  headings: NoteHeading[]
  links: NoteLink[]
  issue?: NoteIssue
}

/**
 * What a list of notes shows of each (see VaultIndex.noteList): no tags, headings nor links, so a
 * listing of a large vault stays small to build and to copy out of the worker.
 */
export type NoteListItem = Pick<NoteMeta, 'path' | 'title' | 'mtime' | 'marker' | 'issue'>

/** One mention of a note in another note. */
export interface Backlink {
  from: VaultPath
  title: string
  /** The line, or the sentence, around the link as plain text, at most CONTEXT_MAX_LENGTH long. */
  context: string
  /** Where the link's text sits in `context`. */
  mention: TextRange
}

export interface SearchHit {
  path: VaultPath
  title: string
  /** An excerpt of the body as plain text, around the first match when the body matched. */
  snippet: string
  score: number
  /** The matched words in `snippet`. */
  highlights: TextRange[]
  /** The matched words in `title`. */
  titleHighlights: TextRange[]
  /** The note's importance marker; absent when it has none. */
  marker?: NoteMarker
}

/** A storage error code, or a failure of the index itself or of the worker it runs in. */
export type IndexErrorCode = VaultFsErrorCode | 'internal' | 'worker'

export interface IndexStatus {
  /**
   * idle: not started; scanning: listing and reading the vault (first open, rebuild, or after the
   * whole vault changed); ready: answering from an up-to-date picture; error: see `error`.
   */
  phase: 'idle' | 'scanning' | 'ready' | 'error'
  /** Notes done so far in the current scan, out of `total`. */
  indexed: number
  total: number
  error?: string
  errorCode?: IndexErrorCode
}

export interface IndexEvent {
  /**
   * Paths whose entry, note data, outgoing link resolution or backlinks changed. [''] means
   * anything may have changed (a scan finished or the index failed).
   */
  changed: VaultPath[]
  status: IndexStatus
}

/**
 * What can be found by name besides plain notes, one kind per screen that shows it. A new kind
 * (the reading list's `type: reading` notes, next) is one more member here and one more branch in
 * the index's `catalog()`; the palette then gives it an icon, a label and a route.
 */
export type CatalogEntry =
  | {
      kind: 'problem'
      /** 'problems/<slug>/problem.md' */
      path: VaultPath
      dir: VaultPath
      title: string
    }
  | { kind: 'course'; path: VaultPath; dir: VaultPath; title: string }
  | {
      kind: 'lesson'
      /** The lesson's note (only written lessons are listed). */
      path: VaultPath
      /** Its course's folder. */
      dir: VaultPath
      /** Its link target in the course's outline. */
      target: string
      title: string
      /** Its course, and its module when it has one ('Grafos › Percursos'). */
      context: string
    }
  | {
      kind: 'deck'
      /** The pack's deck.md. */
      path: VaultPath
      dir: VaultPath
      title: string
      /** Its categories, widest first ('Programação › Python'); absent at the top. */
      context?: string
    }
  | {
      kind: 'roadmap'
      path: VaultPath
      title: string
      /** Its category; absent for none. */
      context?: string
    }
  | {
      kind: 'reading'
      /** A note with `type: reading`, wherever it is. */
      path: VaultPath
      /** The frontmatter `title`, or the file name. */
      title: string
    }

export type CatalogKind = CatalogEntry['kind']

/** The catalog query of the index. */
export interface CatalogIndex {
  /**
   * Every problem, course, written lesson of an outline, pack of cards, roadmap and reading, by the path of
   * its file (a course's lessons right after it, in outline order). From the index's picture only:
   * nothing is read, and the log is not consulted.
   */
  catalog(): Promise<CatalogEntry[]>
}

export interface VaultIndex
  extends
    CatalogIndex,
    TaskIndex,
    ProblemIndex,
    CourseIndex,
    ReviewIndex,
    TrackIndex,
    ActivityIndex,
    DeckIndex,
    ProfileIndex,
    ReadingIndex,
    HealthIndex,
    MarkIndex,
    QuestionIndex {
  status(): Promise<IndexStatus>
  /** Available as soon as the vault is listed, before the notes are read. */
  tree(): Promise<TreeEntry[]>
  note(path: VaultPath): Promise<NoteMeta | null>
  notes(): Promise<NoteMeta[]>
  /**
   * Every note, by path, with only what a list shows (path, title, change time, marker, issue).
   * Prefer it to `notes()` wherever tags, headings and links are not needed.
   */
  noteList(): Promise<NoteListItem[]>
  /** Every note that shares this frontmatter `id`; conflict copies keep the id of the original. */
  byId(id: string): Promise<NoteMeta[]>
  /** Every mention of the note at `path` in other notes, by source path then position. */
  backlinks(path: VaultPath): Promise<Backlink[]>
  resolveLink(target: string, from: VaultPath): Promise<VaultPath | null>
  /** Words in title, headings, tags and body; accents and case ignored; the last word may be partial. */
  search(query: string, limit?: number): Promise<SearchHit[]>
  /** Forgets the cache and reads the whole vault again. */
  rebuild(): Promise<void>
  subscribe(listener: (event: IndexEvent) => void): () => void
}

/** A task of a note as the index read it. */
export interface IndexedTask extends ParsedTask {
  path: VaultPath
  /** The note's title: its file name without '.md'. */
  title: string
  /** The note's stat when the task was read; a TaskRef carrying it is checked against it. */
  stat: Stat
}

/** Task queries of the index. */
export interface TaskIndex {
  /** Every task of every readable note, by note path, then by line. */
  tasks(): Promise<IndexedTask[]>
}

/**
 * A problem as the index knows it: from its problem.md, the files beside it and the event log. A
 * problem whose problem.md cannot be read, or whose frontmatter is wrong, is still listed with
 * what could be read and `issues`.
 */
export interface IndexedProblem extends ProblemProgress {
  /** 'problems/<slug>/problem.md' */
  path: VaultPath
  /** 'problems/<slug>' */
  dir: VaultPath
  /** The frontmatter `title`, or the folder name. */
  title: string
  id?: string
  difficulty?: Difficulty
  topics: string[]
  patterns: string[]
  source?: string
  /** The files in 'solutions/' with a known language, by name. */
  solutions: SolutionFile[]
  /** The stat of problem.md. */
  size: number
  mtime: number
  issues: ProblemIssue[]
}

/** Problem queries of the index. */
export interface ProblemIndex {
  /**
   * Every 'problems/<slug>/problem.md', by path, with its status from the event log of every
   * device. Problems that share an id (a copied folder) share their progress.
   */
  problems(): Promise<IndexedProblem[]>
  /**
   * Weak points by pattern (see patternReport): the problems' `patterns` against the merged log,
   * weakest first, each with the problem to practice. Days are calendar days at `now` (ISO) in
   * `timeZone` (IANA), or in the local zone.
   */
  patterns(now: string, timeZone?: string): Promise<PatternReport>
}

/** An activity of a lesson with what the log says about it. */
export interface IndexedActivity {
  id: string
  kind: ActivityKind
  /** Answers or runs recorded; a card has none (it is reviewed, not answered). */
  attempts: number
  /** The last answer or run was right; null before the first. */
  correct: boolean | null
  /** Some answer or run was right. */
  everCorrect: boolean
  lastAt?: string
}

/** A lesson of a course's outline. */
export interface IndexedLesson {
  /** The outline's link target: the lesson's file name without '.md'. */
  target: string
  /** The lesson's note, or null when it is not written yet (pending). */
  path: VaultPath | null
  /** The lesson's frontmatter `title`, else the outline link's alias, else the target. */
  title: string
  /** Index in the course's `modules`; -1 before the first module. */
  module: number
  id?: string
  /** Marked done in the log (by the lesson's id); a lesson without id is never done. */
  done: boolean
  doneAt?: string
  /** Its valid activities, in order, with their results. */
  activities: IndexedActivity[]
  /** Activity blocks that could not be read. */
  brokenActivities: number
  issues: LessonIssue[]
  /** The name of its module; absent before the first module. */
  moduleName?: string
  /** Image embeds of the lesson that will not show, or not travel with the course; absent when none. */
  mediaProblems?: CourseMediaProblem[]
}

/**
 * A course as the index knows it: its course.md, the lessons its outline names (resolved in the
 * course's folder first, then by the vault's link rule) and the event log. A course whose
 * course.md cannot be read, or is wrong, is still listed with what could be read and `issues`.
 */
export interface IndexedCourse {
  /** 'courses/<folder>/course.md' */
  path: VaultPath
  /** 'courses/<folder>' */
  dir: VaultPath
  /** The frontmatter `title`, or the folder name. */
  title: string
  id?: string
  level?: string
  language?: string
  origin?: { by?: string; at?: string }
  /** Its category's names, widest first; absent when it has none or it could not be read. */
  category?: string[]
  /** Its presentation (the text before the outline) as plain text on one line; absent when none. */
  description?: string
  modules: string[]
  /** Every lesson of the outline, in order, written or not. */
  lessons: IndexedLesson[]
  /** Lessons done, out of every lesson of the outline (pending ones included). */
  done: number
  total: number
  /** The first lesson of the outline not done yet (it may be pending), or null when all are. */
  next: { target: string; path: VaultPath | null } | null
  size: number
  mtime: number
  issues: CourseIssue[]
}

/** Course queries of the index. */
export interface CourseIndex {
  /** Every 'courses/<folder>/course.md', by path, with its lessons and progress from the log. */
  courses(): Promise<IndexedCourse[]>
}

/** Spaced repetition queries of the index. */
export interface ReviewIndex {
  /**
   * The review queue at `now` (ISO time): the card blocks of every note and the problems with an
   * id, scheduled from the whole event log; days are calendar days in `timeZone` (an IANA name),
   * the local zone when absent. See buildReviewQueue.
   */
  reviewQueue(now: string, timeZone?: string): Promise<ReviewQueue>
}

/** An item of a track, resolved and with its state from the log. */
export interface IndexedTrackItem {
  target: string
  /**
   * `[[alvo#Seção]]`: the heading. For a course, a section (module) of its outline: the item is
   * that section, with its own state; for a note, a place in it (the state is the note's).
   */
  heading?: string
  alias?: string
  /** The key of the roadmap block the item is in (its first block, for an item named twice). */
  node: string
  /** The rest of the item's line. */
  text: string
  /** 0-based line in the track's body. */
  line: number
  /**
   * What the link points to: a problem's problem.md, a lesson, a course's course.md, another note,
   * a drawing, another file, or nothing (unresolved).
   */
  kind: 'problem' | 'lesson' | 'course' | 'note' | 'drawing' | 'file' | 'unresolved'
  path: VaultPath | null
  /**
   * The frontmatter title, else the file or folder name, else the alias or target; with a heading,
   * followed by ' › ' and the heading ('Python do zero › Funções').
   */
  title: string
  id?: string
  /** done or open from the log; none: this item has no state (a file, an unresolved link, a note without id). */
  status: 'done' | 'open' | 'none'
  /**
   * An open item already begun: a course or section with some lessons done, a problem tried but not
   * solved. Absent otherwise.
   */
  started?: true
  /** For a course or one of its sections: its lessons done, out of all of them. */
  lessons?: { done: number; total: number }
  /** Why an item that could count does not. */
  issue?: string
}

export interface IndexedTrack {
  path: VaultPath
  /** The frontmatter title, or the file name. */
  title: string
  id?: string
  /**
   * Every item once, in order (unresolved ones included): a file and one of its headings are two
   * items.
   */
  items: IndexedTrackItem[]
  /** Items that name something an earlier item already names; not counted. */
  repeated: { target: string; line: number }[]
  /** Items with a state that are done, out of the items with a state. */
  done: number
  total: number
  /** The first item with a state that is not done, or null. */
  next: { target: string; path: VaultPath | null; kind: IndexedTrackItem['kind'] } | null
  size: number
  mtime: number
  issues: { field: string; message: string }[]
  /** 'roadmap': written as a roadmap; 'track': an old track, read as a spine of its items. */
  format: 'roadmap' | 'track'
  /** Its category (`category: Linguagens`); absent for none or one that cannot be read. */
  category?: string
  /** The roadmap's blocks in reading order, each with its state (see roadmapProgress). */
  nodes: IndexedRoadmapNode[]
  /** The blocks' totals: `total` is every block but the skipped ones; `next` a block's key. */
  roadmap: { done: number; doing: number; skipped: number; total: number; next: string | null }
}

/**
 * A block of a track's roadmap with its state: in a roadmap, from the marks in the log only (its
 * items are references); in an old track, from its item or from the log (see roadmapProgress).
 */
export interface IndexedRoadmapNode {
  key: string
  /** As written; for an old track, the title of the block's item. */
  title: string
  kind: 'main' | 'topic'
  parent?: string
  status: RoadmapNodeStatus
  /** 'items': from the block's items (old tracks only); 'mark': a mark by hand; 'none': neither. */
  source: 'items' | 'mark' | 'none'
  /** The block's items with a state, and how many of them are done (information in a roadmap). */
  done: number
  total: number
  /** The block's items, as positions in the track's `items`, in order, each once. */
  items: number[]
}

/** Track queries of the index. */
export interface TrackIndex {
  /** Every Markdown file under tracks/, by path. */
  tracks(): Promise<IndexedTrack[]>
}

/** Days with study, focus minutes, totals and the review forecast, for the progress screens. */
export interface StudyActivity extends StudySummary {
  /** The review forecast from today (see ReviewQueue.forecast). */
  forecast: { date: string; due: number }[]
}

export interface ActivityIndex {
  /** What the log says about studying at `now` (ISO), in the calendar of `timeZone` (IANA). */
  activity(now: string, timeZone?: string): Promise<StudyActivity>
}

/**
 * The profile's numbers, computed in the index from the whole log and the index's facts (never on
 * the page), and kept until the log, those facts or the time zone change.
 */
export interface ProfileIndex {
  /** Totals, points and level, badges, the activity grid and the per-day series at `now` (ISO). */
  profile(now: string, timeZone?: string): Promise<ProfileSummary>
  /**
   * The history, newest first, `limit` items per page (see historyPage); `cursor` is the previous
   * page's `next`, null for the newest page.
   */
  profileHistory(cursor: string | null, limit: number, timeZone?: string): Promise<HistoryPage>
}

/**
 * A card of a pack with its review state. A card's identity is its id: the same id in two packs (a
 * copied pack) or in a pack and a note is one card with several sources, reviewed once.
 */
export interface IndexedDeckCard {
  id: string
  /** 0-based line of the card's block in the body of deck.md. */
  line: number
  /** '' for a side that is only an image. */
  front: string
  back: string
  frontImage?: DeckMedia
  backImage?: DeckMedia
  /** The FSRS memory after its reviews; null: never reviewed (a new card). */
  memory: ReviewMemory | null
  /** Due by the end of today (the review queue's rule). */
  due: boolean
  /** The rating of its last review in the log, and when. */
  lastRating?: ReviewRating
  lastReviewAt?: string
  /** Learned: reviewed, last rated 3 (good) or 4 (easy), and not due. */
  mastered: boolean
  /** Its id is also written in another pack or note. */
  duplicate: boolean
}

/** A flashcard pack: its deck.md, its folder's place under flashcards/ and its cards' state. */
export interface IndexedDeck {
  /** 'flashcards/<categories>/<pack>/deck.md' */
  path: VaultPath
  /** 'flashcards/<categories>/<pack>' */
  dir: VaultPath
  /** The pack's folder name. */
  folder: string
  /** The folders between flashcards/ and the pack, outermost first. */
  categories: string[]
  /** The frontmatter `title`, or the folder name. */
  title: string
  id?: string
  description?: string
  cover?: DeckMedia
  color?: DeckColor
  /** Valid cards (each id once in the pack). */
  cards: number
  /** Card blocks that cannot be reviewed. */
  broken: number
  /** Cards due by the end of today. */
  due: number
  /** Cards never reviewed. */
  fresh: number
  /** Cards learned (see IndexedDeckCard.mastered), and their share of `cards` (0 when none). */
  mastered: number
  mastery: number
  /** The last review of any of its cards. */
  lastStudiedAt?: string
  /** Bytes of every file in its media/ folder. */
  mediaBytes: number
  size: number
  mtime: number
  issues: DeckIssue[]
}

/** A pack with every card, for its page and its study sessions. */
export interface DeckDetail extends IndexedDeck {
  /** The valid cards, in file order. */
  cardList: IndexedDeckCard[]
  /** Card blocks that cannot be reviewed, with the first reason. */
  brokenCards: { line: number; message: string }[]
}

/** A folder of flashcards/ that is not a pack nor inside one. */
export interface DeckCategory {
  /** The folder name; '' for flashcards/ itself. */
  name: string
  path: VaultPath
  /** The packs right in this folder, by `dir`. */
  decks: VaultPath[]
  children: DeckCategory[]
  /** Over every pack in this folder and below. */
  totals: { decks: number; cards: number; due: number; fresh: number }
}

export interface DeckLibrary {
  now: string
  /** The local calendar day of `now`. */
  today: string
  /** flashcards/ and its categories, sorted by name. */
  root: DeckCategory
  /** Every pack, by path. */
  decks: IndexedDeck[]
  /** deck.md files that are not packs ('flashcards/deck.md'). */
  misplaced: { path: VaultPath; message: string }[]
}

/** Flashcard pack queries of the index. */
export interface DeckIndex {
  /** The packs and categories under flashcards/, with their cards' state at `now` (ISO). */
  decks(now: string, timeZone?: string): Promise<DeckLibrary>
  /** One pack, by its folder, with every card; null when there is no pack there. */
  deck(dir: VaultPath, now: string, timeZone?: string): Promise<DeckDetail | null>
}

/**
 * A reading of the reading queue: a note whose frontmatter says `type: reading`, wherever it is.
 * `url` is only ever a safe http(s) link (see safeReadingUrl); a bad one is left out and reported
 * in `issues`.
 */
export interface IndexedReading extends Omit<ReadingFacts, 'title'> {
  path: VaultPath
  /** The frontmatter `title`, or the file name. */
  title: string
  size: number
  mtime: number
}

/** Reading queue queries of the index. */
export interface ReadingIndex {
  /** Every note with `type: reading`, by path. */
  readings(): Promise<IndexedReading[]>
}

/** A question by its last answer in the log: never answered, right or wrong. */
export type QuestionState = 'new' | 'right' | 'wrong'

/** A question of a topic: its quiz's id, where its block is, and what the log says about it. */
export interface IndexedQuestion {
  id: string
  /** The 0-based line of its block in the body; absent for a lesson's question. */
  line?: number
  state: QuestionState
  attempts: number
  /** The time of its last answer. */
  lastAt?: string
}

/**
 * A topic of the question bank: a file under questions/ (`own`), or a lesson of a course with at
 * least one valid quiz (`course`, read-only here: it is edited in its course).
 */
export interface IndexedQuestionTopic {
  /** The topic's file, or the lesson's note. */
  path: VaultPath
  source: 'own' | 'course'
  /** The topic's first '# ' heading or its file name; a lesson's title. */
  title: string
  /** own: the subjects (folders under questions/); course: the course's title and its module's. */
  groups: string[]
  /** A lesson's course: its folder and title, the lesson's id (the answers' `lesson`) and target. */
  course?: { dir: VaultPath; title: string; lesson?: string; target: string }
  /** The valid quizzes, in file order, each id once. */
  questions: IndexedQuestion[]
  /** Quiz blocks of an own topic that cannot be used, with their line and first reason. */
  broken: { line: number; message: string }[]
  total: number
  /** Questions answered at least once. */
  answered: number
  /** Questions whose last answer was right. */
  right: number
  /** Questions whose last answer was wrong. */
  wrong: number
  /** The time of the topic's last answer. */
  lastAt?: string
}

export interface QuestionBank {
  /** The own topics by path, then each course's lessons in its outline's order. */
  topics: IndexedQuestionTopic[]
}

/** Question bank queries of the index. */
export interface QuestionIndex {
  /** Every topic of the bank and every lesson with quizzes, with each question's state. */
  questions(): Promise<QuestionBank>
}

/** Highlighter marks of lessons (see marks.ts): they live in the event log, never in a lesson. */
export interface MarkIndex {
  /** The `mark` and `mark-change` events of the lesson whose id is `lesson`, in log order. */
  marks(lesson: string): Promise<(MarkEvent | MarkChangeEvent)[]>
}

/** Vault health queries of the index. */
export interface HealthIndex {
  /** What to tidy in the vault, from what the index knows (see vaultHealth); nothing is read for it. */
  health(): Promise<HealthReport>
}

/** An index someone owns: `dispose` stops it and rejects whatever is still waiting. */
export interface VaultIndexHandle extends VaultIndex {
  dispose(): void
}

export interface StoredIndex {
  version: number
  /** One record per note path. */
  entries: Record<string, unknown>
  /** The search index built from exactly these records; only an accelerator, checked on load. */
  search?: unknown
  /** The events of each log file under '.studydom/log', by path, with the stat they were read at. */
  logs?: Record<string, unknown>
}

/** Device-local storage of derived data, keyed by vault id; never inside the vault. */
export interface IndexCache {
  load(vaultId: string): Promise<StoredIndex | null>
  save(vaultId: string, data: StoredIndex): Promise<void>
  clear(vaultId: string): Promise<void>
}
