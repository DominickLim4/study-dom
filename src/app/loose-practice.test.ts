import { describe, expect, it } from 'vitest'
import { quizSource } from './loose-practice'

// A loose activity is drawn from its lesson's text: the quiz block with its id, as written.

const lesson = [
  '---',
  'type: lesson',
  'id: l-1',
  '---',
  '# Funções',
  '',
  '```quiz',
  'id: q-1',
  'question: Quanto é 1 + 1?',
  'options: ["1", "2"]',
  'answer: 1',
  '```',
  '',
  '```card',
  'id: q-2',
  'front: a',
  'back: b',
  '```',
  '',
].join('\n')

describe('quizSource', () => {
  it("is the quiz block's text between its fences", async () => {
    expect(await quizSource(lesson, 'q-1')).toBe(
      'id: q-1\nquestion: Quanto é 1 + 1?\noptions: ["1", "2"]\nanswer: 1\n',
    )
  })

  it('is null for a block that is not a quiz, or an id not in the lesson', async () => {
    expect(await quizSource(lesson, 'q-2')).toBeNull()
    expect(await quizSource(lesson, 'q-9')).toBeNull()
  })
})
