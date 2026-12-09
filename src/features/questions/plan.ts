import type { IndexedQuestionTopic, QuestionState } from '@/vault'

/** How many questions a session holds: a number, or every one that fits the filter. */
export type PracticeAmount = 10 | 20 | 40 | 'all'
/** Which questions go in: all, the never answered, or those last answered wrong. */
export type PracticeWhich = 'all' | 'new' | 'wrong'
/** When the answer is shown: right after each question, or only at the end. */
export type PracticeCheck = 'now' | 'end'

export const PRACTICE_AMOUNTS: readonly PracticeAmount[] = [10, 20, 40, 'all']

export interface PracticeChoice {
  topics: readonly string[]
  /** On: the questions of every topic are shuffled together. Off: one topic after the other, in file order. */
  mix: boolean
  amount: PracticeAmount
  which: PracticeWhich
}

/** One question chosen for a session: where it lives, not what it says (that is read from the file). */
export interface PlannedQuestion {
  id: string
  path: string
  source: 'own' | 'course'
  title: string
  /** The lesson id, for a question of a course: the answer is logged against it. */
  lesson?: string
}

function fits(state: QuestionState, which: PracticeWhich): boolean {
  if (which === 'all') return true
  return which === 'new' ? state === 'new' : state === 'wrong'
}

function candidates(
  bank: readonly IndexedQuestionTopic[],
  topics: readonly string[],
  which: PracticeWhich,
): PlannedQuestion[] {
  const chosen = new Set(topics)
  const seen = new Set<string>()
  const out: PlannedQuestion[] = []
  for (const topic of bank) {
    if (!chosen.has(topic.path)) continue
    for (const question of topic.questions) {
      if (seen.has(question.id) || !fits(question.state, which)) continue
      seen.add(question.id)
      out.push({
        id: question.id,
        path: topic.path,
        source: topic.source,
        title: topic.title,
        ...(topic.course?.lesson === undefined ? {} : { lesson: topic.course.lesson }),
      })
    }
  }
  return out
}

/** Fisher–Yates, with the random source passed in so a test can fix it. */
function shuffle<T>(items: T[], random: () => number): T[] {
  for (let index = items.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    const held = items[index] as T
    items[index] = items[other] as T
    items[other] = held
  }
  return items
}

/** The questions of a session, in the order they will be asked. */
export function pickQuestions(
  bank: readonly IndexedQuestionTopic[],
  choice: PracticeChoice,
  random: () => number,
): PlannedQuestion[] {
  const all = candidates(bank, choice.topics, choice.which)
  const ordered = choice.mix ? shuffle(all, random) : all
  return choice.amount === 'all' ? ordered : ordered.slice(0, choice.amount)
}

/** How many questions the chosen topics hold under the filter, before the amount is applied. */
export function availableCount(
  bank: readonly IndexedQuestionTopic[],
  topics: readonly string[],
  which: PracticeWhich,
): number {
  return candidates(bank, topics, which).length
}
