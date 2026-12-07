import type { VaultPath } from '@/platform/types'
import {
  basename,
  dirname,
  headingKey,
  isProblemPath,
  isTrackPath,
  matchTitles,
  pathKey,
  type IndexedCourse,
  type IndexedProblem,
  type IndexedTrack,
  type NoteListItem,
  type RoadmapLink,
  type SearchHit,
} from '@/vault'

// What a track can point to, as the guide offers it: notes, lessons, problems, courses and the
// sections (modules) of a course from the index, found by title (and by text through the index's
// search), each written as the link the track's reader resolves back to it. Pure, so the choice of
// link can be tested without a screen.

export type CandidateKind = 'note' | 'lesson' | 'problem' | 'course' | 'module'

export interface Candidate {
  kind: CandidateKind
  /** For a section of a course: 'Curso › Seção'. */
  title: string
  /** The file the item points to: the note, the lesson, problem.md or course.md. */
  path: VaultPath
  /** Where it lives, for telling apart two of the same name: a folder, or the course's title. */
  place: string
  /** For a section of a course: its heading in course.md, as written. */
  module?: string
}

/**
 * What a link points to, for telling linked things apart: the file, and the heading when there is
 * one (a course and one of its sections are two different things).
 */
export function linkKey(path: VaultPath, heading?: string): string {
  return heading === undefined ? pathKey(path) : `${pathKey(path)}#${headingKey(heading)}`
}

/** The linkKey of a candidate. */
export function candidateKey(item: Candidate): string {
  return linkKey(item.path, item.module)
}

/** An item chosen in the guide: a candidate, or an item the track already had (by its line). */
export interface PickedItem {
  key: string
  kind: CandidateKind | 'other'
  title: string
  path: VaultPath | null
  /** The link to write for a new item. */
  target?: string
  /** The 0-based body line of an item the track already had. */
  line?: number
}

function withoutMd(path: VaultPath): string {
  return path.toLowerCase().endsWith('.md') ? path.slice(0, -'.md'.length) : path
}

/**
 * Everything a track can point to, by kind (courses, sections of courses, lessons, problems,
 * notes), then by title; a course's sections in the order of its outline.
 */
export function trackCandidates(
  notes: readonly NoteListItem[],
  problems: readonly IndexedProblem[],
  courses: readonly IndexedCourse[],
): Candidate[] {
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
  const byTitle = (a: Candidate, b: Candidate) => collator.compare(a.title, b.title)
  const taken = new Set<string>()
  const courseItems: Candidate[] = []
  const lessonItems: Candidate[] = []
  const sorted = [...courses].sort((a, b) => collator.compare(a.title, b.title))
  const moduleItems: Candidate[] = []
  for (const course of sorted) {
    const seen = new Set<string>()
    for (const name of course.modules) {
      const module = name.trim()
      if (module === '' || seen.has(headingKey(module))) continue
      seen.add(headingKey(module))
      moduleItems.push({
        kind: 'module',
        title: `${course.title} › ${module}`,
        path: course.path,
        place: course.title,
        module,
      })
    }
  }
  for (const course of courses) {
    taken.add(pathKey(course.path))
    courseItems.push({ kind: 'course', title: course.title, path: course.path, place: course.dir })
    for (const lesson of course.lessons) {
      if (lesson.path === null || taken.has(pathKey(lesson.path))) continue
      taken.add(pathKey(lesson.path))
      lessonItems.push({
        kind: 'lesson',
        title: lesson.title,
        path: lesson.path,
        place: course.title,
      })
    }
  }
  const problemItems = problems.map((problem): Candidate => {
    taken.add(pathKey(problem.path))
    return { kind: 'problem', title: problem.title, path: problem.path, place: problem.dir }
  })
  const noteItems = notes
    .filter(
      (note) =>
        !taken.has(pathKey(note.path)) && !isTrackPath(note.path) && !isProblemPath(note.path),
    )
    .map((note): Candidate => ({
      kind: 'note',
      title: note.title,
      path: note.path,
      place: dirname(note.path),
    }))
  return [
    ...courseItems.sort(byTitle),
    ...moduleItems,
    ...lessonItems.sort(byTitle),
    ...problemItems.sort(byTitle),
    ...noteItems.sort(byTitle),
  ]
}

/**
 * The candidates for `query`: titles that match first (best first), then those whose text matched
 * in the index's search (`hits`), each once; without a query, the first `limit` of all.
 */
export function searchCandidates(
  candidates: readonly Candidate[],
  query: string,
  hits: readonly SearchHit[] = [],
  limit = 30,
): Candidate[] {
  if (query.trim() === '') return candidates.slice(0, limit)
  const byKey = new Map(candidates.map((item) => [candidateKey(item), item]))
  const found: Candidate[] = []
  const seen = new Set<string>()
  const add = (key: string) => {
    const item = byKey.get(key)
    if (item === undefined || seen.has(key) || found.length >= limit) return
    seen.add(key)
    found.push(item)
  }
  // Titles are matched by key: a course and its sections share a file.
  const titled = candidates.map((item) => ({ path: candidateKey(item), title: item.title }))
  for (const match of matchTitles(query, titled, limit)) add(match.path)
  // A text hit is the file's: the course, not its sections.
  for (const hit of hits) add(pathKey(hit.path))
  return found
}

/**
 * The link a track writes to reach `item`, given how the vault resolves a link (`resolve`, as the
 * index does from a track). A note or lesson by its name when that name leads to it, else by its
 * path; a problem or course by its folder's name when no note takes that name and no other
 * problem or course has it, else by the folder's path.
 */
export async function linkTargetFor(
  item: Candidate,
  candidates: readonly Candidate[],
  resolve: (target: string) => Promise<VaultPath | null>,
): Promise<string> {
  if (item.kind === 'problem' || item.kind === 'course' || item.kind === 'module') {
    const dir = dirname(item.path)
    const name = basename(dir)
    const sameName = candidates.some(
      (other) =>
        (other.kind === 'problem' || other.kind === 'course') &&
        other.path !== item.path &&
        pathKey(basename(dirname(other.path))) === pathKey(name),
    )
    if (!sameName && (await resolve(name)) === null) return name
    return dir
  }
  const name = withoutMd(basename(item.path))
  const resolved = await resolve(name)
  return resolved !== null && pathKey(resolved) === pathKey(item.path) ? name : withoutMd(item.path)
}

/**
 * The link a roadmap writes for `item` (see linkTargetFor): for a section of a course, the course's
 * link with the section's heading (`[[Python#Funções]]`).
 */
export async function linkFor(
  item: Candidate,
  candidates: readonly Candidate[],
  resolve: (target: string) => Promise<VaultPath | null>,
): Promise<RoadmapLink> {
  const target = await linkTargetFor(item, candidates, resolve)
  return item.module === undefined ? { target } : { target, heading: item.module }
}

/** True when `heading` can be written in a link's heading and read back as itself. */
export function isLinkHeading(heading: string): boolean {
  return heading.trim() === heading && heading !== '' && !/[[\]|#^\n\r]/u.test(heading)
}

/** The items a track has now, as the guide's list starts from them when editing. */
export function pickedFromTrack(track: IndexedTrack): PickedItem[] {
  return track.items.map((item) => ({
    key: `line:${String(item.line)}`,
    kind:
      item.kind === 'note' ||
      item.kind === 'lesson' ||
      item.kind === 'problem' ||
      item.kind === 'course'
        ? item.kind
        : 'other',
    title: item.title,
    path: item.path,
    line: item.line,
  }))
}

/** True when `candidate` is already in `items`. */
export function isPicked(items: readonly PickedItem[], candidate: Candidate): boolean {
  const key = pathKey(candidate.path)
  return items.some((item) => item.path !== null && pathKey(item.path) === key)
}
