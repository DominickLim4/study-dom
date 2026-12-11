import type { Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'

// Where Questões sends the person, as places: the module's command, its provider and its screen
// all go to the bank or to a topic this way. Light: the first load carries it.

export const QUESTIONS_ID = 'questions'

/** The segment before a topic's path: '#/questions/tema/<path>'. */
export const TOPIC_SEGMENT = 'tema'

/** Where Questões is shown: the bank, or one topic (a file of questions/, or a lesson). */
export interface QuestionsLocation {
  topic: VaultPath | null
}

export const BANK: QuestionsLocation = { topic: null }

export function bankPlace(): Place {
  return { name: 'module', module: QUESTIONS_ID }
}

export function topicPlace(path: VaultPath): Place {
  return { name: 'module', module: QUESTIONS_ID, path: [TOPIC_SEGMENT, ...path.split('/')] }
}
