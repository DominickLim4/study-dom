import type { LooseItem, LoosePick } from '@/features/review'
import type { VaultFS, VaultPath } from '@/platform/types'
import { splitFrontmatter } from '@/vault'

// The loose activities of a mixed review session: the quizzes Revisão picked from lessons done,
// read from their lessons as written. Drawn by the courses' own activity block, so answering one
// records what answering it in its lesson records (an `activity` event), never a `review`.

/** A loose quiz with what drawing it needs: its lesson and its block's text. */
export interface LooseQuiz extends LooseItem {
  path: VaultPath
  source: string
}

/**
 * The text between the fences of the quiz block `id` of a lesson's text; null when the lesson has
 * no valid quiz with that id. Loads the YAML reader on first use.
 */
export async function quizSource(text: string, id: string): Promise<string | null> {
  const { extractActivities } = await import('@/vault/lazy')
  const { body } = splitFrontmatter(text)
  const block = extractActivities(body).find(
    (found) => found.kind === 'quiz' && found.id === id && found.activity !== undefined,
  )
  return block === undefined ? null : body.slice(block.contentStart, block.contentEnd)
}

/** The picks that can be drawn, in order; a lesson that cannot be read now is left out. */
export async function loadLooseQuizzes(
  fs: VaultFS,
  picks: readonly LoosePick[],
): Promise<LooseQuiz[]> {
  const quizzes: LooseQuiz[] = []
  for (const pick of picks) {
    try {
      const { text } = await fs.readText(pick.path)
      const source = await quizSource(text, pick.activity)
      if (source !== null) {
        quizzes.push({
          key: pick.key,
          lesson: pick.lesson,
          course: pick.course,
          path: pick.path,
          source,
        })
      }
    } catch {
      // Not readable now (moved, being written): the session goes on without it.
    }
  }
  return quizzes
}
