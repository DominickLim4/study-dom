import type { VaultPath } from '@/platform/types'
import { isInBlogDir } from '@/vault/blog'
import { isDeckPath } from '@/vault/deck-format'
import { DRAWING_EXTENSION } from '@/vault/drawings'
import { basename, dirname, pathKey } from '@/vault/paths'
import { isProblemPath } from '@/vault/problem-format'
import { isQuestionTopicPath, topicTitle } from '@/vault/question-format'
import type { ProfileFacts } from '@/vault/profile/model'
import type { HistoryItem, TitleLookup } from '@/vault/profile/summary'
import { byPath, titleOf, type Picture } from './picture'
import type { IndexedCourse } from './types'

// What the profile needs from the index: the facts that change points and badges (problem
// difficulty, course outlines, pack cards, packs and published posts), and the titles the history
// shows, both from the current picture.

/** Characters of a card's front shown as its title in the history. */
const CARD_TITLE_LENGTH = 80

/** The facts of the picture, in path order so the same vault always gives the same facts. */
export function profileFacts(picture: Picture, courses: readonly IndexedCourse[]): ProfileFacts {
  const problems: ProfileFacts['problems'][number][] = []
  const deckCards: string[] = []
  const decks: ProfileFacts['decks'][number][] = []
  const posts: ProfileFacts['posts'][number][] = []
  for (const path of [...picture.notes.keys()].sort(byPath)) {
    const record = picture.notes.get(path)?.record
    if (record === undefined) continue
    const problem = record.problem
    if (problem?.id !== undefined && isProblemPath(path)) {
      problems.push(
        problem.difficulty === undefined
          ? { id: problem.id }
          : { id: problem.id, difficulty: problem.difficulty },
      )
    }
    if (isDeckPath(path)) {
      const dir = dirname(path)
      const deck: ProfileFacts['decks'][number] = {
        dir,
        title: record.deck?.title ?? basename(dir),
      }
      if (record.deck?.id !== undefined) deck.id = record.deck.id
      decks.push(deck)
      for (const card of record.cards ?? []) deckCards.push(card.id)
    }
    const post = record.post
    if (post !== undefined && !post.draft && isInBlogDir(path)) {
      const entry: ProfileFacts['posts'][number] = {
        path,
        title: post.title ?? titleOf(path),
        date: post.date,
      }
      if (post.created !== undefined) entry.created = post.created
      posts.push(entry)
    }
  }
  return {
    problems,
    courses: courses.map((course) => ({
      key: course.id ?? course.path,
      lessons: course.lessons.map((lesson) =>
        lesson.path === null || lesson.id === undefined ? null : lesson.id,
      ),
    })),
    deckCards: [...new Set(deckCards)].sort(),
    decks,
    posts,
  }
}

/** A text that is the same exactly when the facts are (for caching what was computed from them). */
export function factsKey(facts: ProfileFacts): string {
  return JSON.stringify(facts)
}

function cut(text: string, length: number): string {
  const line = text.replace(/\s+/gu, ' ').trim()
  return line.length <= length
    ? line
    : `${line.slice(0, length - 1).replace(/[\uD800-\uDBFF]$/u, '')}…`
}

/** Titles of what the history refers to, as the picture has them now. */
export function titleLookup(picture: Picture, courses: readonly IndexedCourse[]): TitleLookup {
  const byKind = {
    note: new Map<string, { title: string; path: VaultPath }>(),
    problem: new Map<string, { title: string; path: VaultPath }>(),
    lesson: new Map<string, { title: string; path: VaultPath }>(),
    card: new Map<string, { title: string; path: VaultPath }>(),
    activity: new Map<string, { title: string; path: VaultPath }>(),
  }
  const keep = (
    map: Map<string, { title: string; path: VaultPath }>,
    id: string,
    title: string,
    path: VaultPath,
  ) => {
    if (!map.has(id)) map.set(id, { title, path })
  }
  for (const path of [...picture.notes.keys()].sort(byPath)) {
    const record = picture.notes.get(path)?.record
    if (record === undefined) continue
    if (record.id !== undefined) keep(byKind.note, record.id, titleOf(path), path)
    const problem = record.problem
    if (problem?.id !== undefined && isProblemPath(path)) {
      keep(byKind.problem, problem.id, problem.title ?? basename(dirname(path)), path)
    }
    const lesson = record.lesson
    if (lesson !== undefined) {
      const title = lesson.title ?? titleOf(path)
      const id = lesson.id ?? record.id
      if (id !== undefined) keep(byKind.lesson, id, title, path)
      for (const activity of lesson.activities) keep(byKind.activity, activity.id, title, path)
    }
    // A question of the bank goes by its topic: its title and its file.
    if (record.questions !== undefined && isQuestionTopicPath(path)) {
      const title = topicTitle(path, record.headings)
      for (const quiz of record.questions.quizzes) keep(byKind.activity, quiz.id, title, path)
    }
    for (const card of record.cards ?? []) {
      const front = cut(card.front, CARD_TITLE_LENGTH)
      keep(byKind.card, card.id, front === '' ? (record.deck?.title ?? titleOf(path)) : front, path)
    }
  }
  const coursesByKey = new Map<string, IndexedCourse>()
  for (const course of courses) {
    if (course.id !== undefined && !coursesByKey.has(course.id)) coursesByKey.set(course.id, course)
    coursesByKey.set(pathKey(course.path), course)
  }

  return (item: HistoryItem) => {
    switch (item.kind) {
      case 'course': {
        const course =
          (item.id === undefined ? undefined : coursesByKey.get(item.id)) ??
          (item.path === undefined ? undefined : coursesByKey.get(pathKey(item.path)))
        return course === undefined ? null : { title: course.title, path: course.path }
      }
      case 'post': {
        const record = item.path === undefined ? undefined : picture.notes.get(item.path)?.record
        return record?.post === undefined || item.path === undefined
          ? null
          : { title: record.post.title ?? titleOf(item.path), path: item.path }
      }
      case 'deck': {
        if (item.path === undefined) return null
        const path = `${item.path}/deck.md`
        const record = picture.notes.get(path)?.record
        return record === undefined
          ? null
          : { title: record.deck?.title ?? basename(item.path), path }
      }
      case 'drawing':
      case 'note':
      case 'problem':
      case 'lesson':
      case 'card':
      case 'activity': {
        const map = item.kind === 'drawing' ? byKind.note : byKind[item.kind]
        const found = item.id === undefined ? undefined : map.get(item.id)
        if (found !== undefined) return { ...found }
        if (item.path === undefined || !picture.entries.has(item.path)) return null
        const name = titleOf(item.path)
        return {
          title: name.toLowerCase().endsWith(DRAWING_EXTENSION)
            ? name.slice(0, -DRAWING_EXTENSION.length)
            : name,
          path: item.path,
        }
      }
    }
  }
}
