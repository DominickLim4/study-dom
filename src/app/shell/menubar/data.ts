import { useEffect, useState } from 'react'
import { buildTree, isHiddenIn, viewTree } from '@/features/notes/files'
import { facets } from '@/features/problems/filters'
import { taskFacts } from '@/features/tasks'
import type { VaultFS, VaultPath } from '@/platform/types'
import { useOpenVault, useVaultIndex } from '@/session'
import {
  DIFFICULTIES,
  pathKey,
  trackIndexChanges,
  type DeckCategory,
  type Difficulty,
  type IndexedCourse,
  type VaultIndex,
} from '@/vault'

// What the menu bar's menus list, read from the index in the background (never when a menu opens)
// and kept small: each area's facts, cut to what a menu can show. Read once when the bar appears,
// then again for the areas a change touches, at most every few seconds.

/** Changes reach the menus at most this often: typing in a note does not reread everything. */
const EVERY_MS = 2000
/** What a menu shows of a list it lists in full elsewhere, before "Ver todos…". */
export const MENU_CAP = 12
const RECENT_NOTES = 8
const RECENT_PROBLEMS = 6
const RECENT_POSTS = 6
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export interface FolderSummary {
  path: VaultPath
  name: string
  children: { path: VaultPath; name: string }[]
}

export interface NotesSummary {
  folders: FolderSummary[]
  recent: { path: VaultPath; title: string }[]
  /** Notes in "Minhas notas". */
  total: number
}

export interface CourseSummary {
  dir: VaultPath
  title: string
  category?: string[]
  done: number
  total: number
  /** `target` is the lesson's outline target, its place on the course screen. */
  next: { title: string; target: string; path: VaultPath | null } | null
  /** The first MENU_CAP lessons; `path` null for one not written yet. */
  lessons: { title: string; target: string; path: VaultPath | null; done: boolean }[]
  lessonCount: number
}

export interface DeckFolderSummary {
  name: string
  /** 'flashcards' or 'flashcards/<folders>'. */
  path: VaultPath
  children: DeckFolderSummary[]
  packs: { dir: VaultPath; title: string; due: number }[]
  decks: number
}

export interface ProblemsSummary {
  total: number
  topics: { label: string; count: number }[]
  difficulties: { value: Difficulty; count: number }[]
  recent: { dir: VaultPath; title: string }[]
}

export interface BlogSummary {
  labels: { label: string; count: number }[]
  recent: { path: VaultPath; title: string }[]
}

export interface TasksSummary {
  today: number
  upcoming: number
  /** Notes with open tasks. */
  notes: number
}

export interface MenuData {
  notes: NotesSummary | null
  courses: CourseSummary[] | null
  decks: DeckFolderSummary | null
  problems: ProblemsSummary | null
  tracks: { path: VaultPath; title: string; done: number; total: number }[] | null
  blog: BlogSummary | null
  tasks: TasksSummary | null
  review: number | null
}

export const NO_MENU_DATA: MenuData = {
  notes: null,
  courses: null,
  decks: null,
  problems: null,
  tracks: null,
  blog: null,
  tasks: null,
  review: null,
}

export type MenuArea = Exclude<keyof MenuData, never>

const AREAS: readonly MenuArea[] = [
  'tasks',
  'review',
  'notes',
  'courses',
  'tracks',
  'decks',
  'problems',
  'blog',
]

// ---- summaries (pure) --------------------------------------------------------------------------

export function notesSummary(
  tree: Parameters<typeof buildTree>[0],
  notes: readonly { path: VaultPath; title: string; mtime: number }[],
): NotesSummary {
  const view = viewTree(buildTree(tree), 'notes')
  const folders = view.children
    .filter((node) => node.kind === 'dir')
    .map((node) => ({
      path: node.path,
      name: node.name,
      children: node.children
        .filter((child) => child.kind === 'dir')
        .map((child) => ({ path: child.path, name: child.name })),
    }))
  const own = notes.filter((note) => !isHiddenIn('notes', note.path))
  const recent = [...own]
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, RECENT_NOTES)
    .map(({ path, title }) => ({ path, title }))
  return { folders, recent, total: own.length }
}

export function courseSummary(course: IndexedCourse): CourseSummary {
  const nextLesson =
    course.next === null
      ? null
      : (course.lessons.find((lesson) => lesson.target === course.next?.target) ?? null)
  const summary: CourseSummary = {
    dir: course.dir,
    title: course.title,
    done: course.done,
    total: course.total,
    next:
      nextLesson === null
        ? null
        : { title: nextLesson.title, target: nextLesson.target, path: nextLesson.path },
    lessons: course.lessons.slice(0, MENU_CAP).map((lesson) => ({
      title: lesson.title,
      target: lesson.target,
      path: lesson.path,
      done: lesson.done,
    })),
    lessonCount: course.lessons.length,
  }
  if (course.category !== undefined) summary.category = [...course.category]
  return summary
}

export function decksSummary(
  root: DeckCategory,
  decks: readonly { dir: VaultPath; title: string; due: number }[],
): DeckFolderSummary {
  const byDir = new Map(decks.map((deck) => [pathKey(deck.dir), deck]))
  const walk = (category: DeckCategory): DeckFolderSummary => ({
    name: category.name,
    path: category.path,
    children: category.children.map(walk),
    packs: category.decks
      .map((dir) => byDir.get(pathKey(dir)))
      .filter((deck) => deck !== undefined)
      .map(({ dir, title, due }) => ({ dir, title, due })),
    decks: category.totals.decks,
  })
  return walk(root)
}

export function problemsSummary(problems: Parameters<typeof facets>[0]): ProblemsSummary {
  const counts = new Map<Difficulty, number>()
  for (const problem of problems) {
    if (problem.difficulty !== undefined) {
      counts.set(problem.difficulty, (counts.get(problem.difficulty) ?? 0) + 1)
    }
  }
  const recent = [...problems]
    .sort(
      (a, b) => (b.lastAttemptAt ?? '').localeCompare(a.lastAttemptAt ?? '') || b.mtime - a.mtime,
    )
    .slice(0, RECENT_PROBLEMS)
    .map(({ dir, title }) => ({ dir, title }))
  return {
    total: problems.length,
    topics: facets(problems).topics.map(({ label, count }) => ({ label, count })),
    difficulties: DIFFICULTIES.map((value) => ({ value, count: counts.get(value) ?? 0 })),
    recent,
  }
}

// ---- reading -----------------------------------------------------------------------------------

type Read = (index: VaultIndex, fs: VaultFS) => Promise<Partial<MenuData>>

const readers: Record<MenuArea, Read> = {
  notes: async (index) => {
    const [tree, notes] = await Promise.all([index.tree(), index.noteList()])
    return { notes: notesSummary(tree, notes) }
  },
  courses: async (index) => ({ courses: (await index.courses()).map(courseSummary) }),
  decks: async (index) => {
    const library = await index.decks(new Date().toISOString(), TIME_ZONE)
    return { decks: decksSummary(library.root, library.decks) }
  },
  problems: async (index) => ({ problems: problemsSummary(await index.problems()) }),
  tracks: async (index) => ({
    // A roadmap counts its blocks (see IndexedTrack.roadmap), not its items.
    tracks: (await index.tracks()).map(({ path, title, roadmap }) => ({
      path,
      title,
      done: roadmap.done,
      total: roadmap.total,
    })),
  }),
  blog: async (_index, fs) => {
    // The blog's reader parses YAML: it loads apart, and only for this menu.
    const { readBlog, publishedPosts, labelCounts } = await import('@/vault/lazy')
    const posts = publishedPosts((await readBlog(fs)).posts)
    return {
      blog: {
        labels: labelCounts(posts),
        recent: posts.slice(0, RECENT_POSTS).map(({ path, title }) => ({ path, title })),
      },
    }
  },
  tasks: async (index) => {
    const tasks = await index.tasks()
    const facts = taskFacts(tasks, localToday())
    const notes = new Set(tasks.filter((task) => !task.checked).map((task) => task.path))
    return { tasks: { today: facts.today, upcoming: facts.open - facts.today, notes: notes.size } }
  },
  review: async (index) => {
    const queue = await index.reviewQueue(new Date().toISOString(), TIME_ZONE)
    return { review: queue.counts.due + queue.fresh.length }
  },
}

function localToday(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** The areas whose menus a change at these paths can alter ([''] or none known: every area). */
export function areasTouched(paths: readonly VaultPath[]): Set<MenuArea> {
  if (paths.length === 0 || paths.includes('')) return new Set(AREAS)
  const areas = new Set<MenuArea>(['tasks', 'review'])
  for (const path of paths) {
    const top = pathKey(path.split('/')[0] ?? '')
    if (top === 'courses') areas.add('courses')
    else if (top === 'problems') areas.add('problems')
    else if (top === 'tracks') areas.add('tracks')
    else if (top === 'flashcards') areas.add('decks')
    else if (top === 'blog') areas.add('blog')
    if (!isHiddenIn('notes', path)) areas.add('notes')
  }
  return areas
}

/** Areas the event log feeds: progress, due cards, attempts. */
const LOG_AREAS: readonly MenuArea[] = ['courses', 'decks', 'problems', 'tracks', 'review']

/**
 * The menus' data while the bar is shown: read in the background when it appears and again after
 * changes (by area), so opening a menu never waits for the index.
 */
export function useMenuData(logVersion: number): MenuData {
  const index = useVaultIndex()
  const vault = useOpenVault()
  const [state, setState] = useState<{ index: VaultIndex; data: MenuData } | null>(null)

  useEffect(() => {
    if (index === null) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const pending = new Set<MenuArea>()
    const read = (areas: Iterable<MenuArea>) => {
      for (const area of areas) {
        readers[area](index, vault.fs).then(
          (part) => {
            if (!alive) return
            setState((previous) => ({
              index,
              data: { ...(previous?.index === index ? previous.data : NO_MENU_DATA), ...part },
            }))
          },
          () => {
            // A menu that cannot be read keeps what it showed; the area's screen says what failed.
          },
        )
      }
    }
    const flush = () => {
      timer = null
      const areas = [...pending]
      pending.clear()
      read(areas)
    }
    const later = (areas: Iterable<MenuArea>) => {
      for (const area of areas) pending.add(area)
      timer ??= setTimeout(flush, EVERY_MS)
    }
    read(AREAS)
    // Only changes, and the index turning ready again (never the progress of a scan).
    const changes = trackIndexChanges()
    const stop = index.subscribe((event) => {
      if (!changes(event)) return
      later(areasTouched(event.changed))
    })
    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      stop()
    }
  }, [index, vault])

  // The log changed (a lesson done, a review, an attempt): the areas it feeds, read again.
  useEffect(() => {
    if (index === null || logVersion === 0) return
    let alive = true
    for (const area of LOG_AREAS) {
      readers[area](index, vault.fs).then(
        (part) => {
          if (alive) {
            setState((previous) =>
              previous?.index === index ? { index, data: { ...previous.data, ...part } } : previous,
            )
          }
        },
        () => undefined,
      )
    }
    return () => {
      alive = false
    }
  }, [index, logVersion, vault])

  return state !== null && state.index === index ? state.data : NO_MENU_DATA
}
