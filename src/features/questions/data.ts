import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import type { ActivityInput } from '@/vault'
import {
  readTopicQuestions,
  undoRemoveQuestion,
  type QuestionContent,
  type RemovedQuestion,
  type TopicQuestion,
} from '@/vault/lazy'
import type { PlannedQuestion } from './plan'

// The text of the questions, read from their files when they are shown: the index keeps only
// where each one is and how it was answered.

/** The questions of a file, as they are now; null when the file is gone. */
export async function readTopic(
  fs: VaultFS,
  path: VaultPath,
): Promise<ReturnType<typeof readTopicQuestions> | null> {
  try {
    const { text } = await fs.readText(path)
    return readTopicQuestions(text)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
}

/** The text of every question of a session that is still in its file, by id. */
export async function loadSessionQuestions(
  fs: VaultFS,
  items: readonly PlannedQuestion[],
): Promise<Map<string, QuestionContent>> {
  const paths = [...new Set(items.map((item) => item.path))]
  const key = (path: string, id: string) => `${path}\n${id}`
  const wanted = new Set(items.map((item) => key(item.path, item.id)))
  const found = new Map<string, QuestionContent>()
  const read = await Promise.all(paths.map((path) => readTopic(fs, path)))
  paths.forEach((path, index) => {
    for (const question of read[index]?.questions ?? []) {
      if (wanted.has(key(path, question.id)) && !found.has(question.id)) {
        found.set(question.id, question.content)
      }
    }
  })
  return found
}

/** Whether `chosen` (option indexes) is exactly the set of right options. */
export function isRight(content: QuestionContent, chosen: readonly number[]): boolean {
  const picked = [...new Set(chosen)].sort((a, b) => a - b)
  const right = [...content.answer].sort((a, b) => a - b)
  return picked.length === right.length && picked.every((value, index) => value === right[index])
}

/** The selection after option `index` is chosen: one at a time when there is one right option. */
export function toggleChoice(
  content: QuestionContent,
  chosen: readonly number[],
  index: number,
): number[] {
  if (index < 0 || index >= content.options.length) return [...chosen]
  if (content.answer.length <= 1) return [index]
  return chosen.includes(index)
    ? chosen.filter((value) => value !== index)
    : [...chosen, index].sort((a, b) => a - b)
}

/** The log event of an answer: a lesson's question by its lesson, one of the bank by its topic. */
export function answerEvent(question: PlannedQuestion, correct: boolean): ActivityInput {
  return {
    activity: question.id,
    kind: 'quiz',
    correct,
    ...(question.source === 'course'
      ? question.lesson === undefined
        ? {}
        : { lesson: question.lesson }
      : { topic: question.path }),
  }
}

/**
 * Brings back a question moved to the trash. Text typed in the topic and not saved yet is saved
 * first, so the undo reads the file as it really is and never writes over that text.
 */
export async function undoRemoval(
  session: { flushPending: (path?: VaultPath) => Promise<boolean> },
  fs: VaultFS,
  path: VaultPath,
  removed: RemovedQuestion,
): ReturnType<typeof undoRemoveQuestion> {
  await session.flushPending(path)
  return undoRemoveQuestion(fs, path, removed)
}

export type { QuestionContent, TopicQuestion }
