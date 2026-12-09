import type { VaultPath } from '@/platform/types'
import { basename, dirname, pathKey } from './paths'

// The question bank's place and shape, without the YAML library, so page code may import it.
//
//   questions/<matéria>/…/<tema>.md   one file is one topic; the folders above it group topics
//
// A topic is an ordinary note: its title is its first '# ' heading (else its file name), and its
// questions are `quiz` activity blocks (see activity-format.ts), the same blocks a lesson holds. A
// true-or-false question is a quiz whose two options are exactly "Certo" and "Errado". Answers go
// to the event log as `activity` events (see log/events.ts); nothing about them is written in the
// topic's file.

export const QUESTIONS_DIR = 'questions'

/** The two options of a true-or-false question, in the order the app writes them. */
export const TRUE_FALSE_OPTIONS = ['Certo', 'Errado'] as const

/** Bounds on what is pasted into "Importar questões…" and on a topic's name. */
export const QUESTION_LIMITS = {
  /** The pasted text, in UTF-8 bytes. */
  maxPasteBytes: 512 * 1024,
  /** Questions taken from one paste; the rest are reported. */
  maxImport: 200,
  /** A topic's title, in characters. */
  maxTitleLength: 200,
  /** Folders of subjects between questions/ and a topic. */
  maxGroupDepth: 4,
} as const

const DIR_KEY = `${QUESTIONS_DIR}/`
/** The event log's folder ('.studydom/log'), written out: the log's module stays out of here. */
const LOG_KEY = '.studydom/log/'
const COURSES_KEY = 'courses/'

/** True for questions/ itself and everything under it, compared as the vault compares paths. */
export function isInQuestionsDir(path: VaultPath): boolean {
  const key = pathKey(path)
  return key === QUESTIONS_DIR || key.startsWith(DIR_KEY)
}

/** True for a Markdown file under questions/, at any depth: a topic of the bank. */
export function isQuestionTopicPath(path: VaultPath): boolean {
  const key = pathKey(path)
  return key.startsWith(DIR_KEY) && key.endsWith('.md') && key.length > DIR_KEY.length + 3
}

/** The folders between questions/ and the topic's file, outermost first. */
export function topicGroups(path: VaultPath): string[] {
  return dirname(path).split('/').slice(1)
}

/** A topic's title: its first level-one heading with text, else its file name without '.md'. */
export function topicTitle(
  path: VaultPath,
  headings: readonly { level: number; text: string }[],
): string {
  const heading = headings.find((item) => item.level === 1 && item.text.trim() !== '')
  if (heading !== undefined) return heading.text.trim()
  return basename(path).replace(/\.md$/iu, '')
}

/** The text of a new topic: its title as the file's first heading. */
export function topicFileText(title: string): string {
  return `# ${title.replace(/\s+/gu, ' ').trim()}\n`
}

/** True when the options are "Certo" and "Errado" (in either order, case and spaces aside). */
export function isTrueFalse(options: readonly string[]): boolean {
  if (options.length !== 2) return false
  const words = options.map((option) => option.trim().toLocaleLowerCase('pt-BR')).sort()
  return words[0] === 'certo' && words[1] === 'errado'
}

/**
 * True when a change to `paths` (as an index event reports them) may change the bank: a topic,
 * a course (its lessons' quizzes), the event log (answers), or the whole vault.
 */
export function affectsQuestions(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => {
    if (path === '') return true
    const key = pathKey(path)
    return key.startsWith(DIR_KEY) || key.startsWith(COURSES_KEY) || key.startsWith(LOG_KEY)
  })
}
