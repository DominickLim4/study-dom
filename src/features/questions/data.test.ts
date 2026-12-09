import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { removeQuestion } from '@/vault/lazy'
import {
  answerEvent,
  isRight,
  loadSessionQuestions,
  readTopic,
  toggleChoice,
  undoRemoval,
} from './data'

const TOPIC = `# Redes

\`\`\`quiz
id: q-1
question: Qual camada roteia?
options: [Enlace, Rede]
answer: 1
\`\`\`

\`\`\`quiz
id: q-2
question: TCP e UDP são de transporte.
options: [Certo, Errado]
answer: 0
\`\`\`
`

describe('reading questions for a session', () => {
  it('takes the text of each question from its file, and leaves out what is gone', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('questions/Redes.md', TOPIC)
    const found = await loadSessionQuestions(fs, [
      { id: 'q-2', path: 'questions/Redes.md', source: 'own', title: 'Redes' },
      { id: 'q-9', path: 'questions/Redes.md', source: 'own', title: 'Redes' },
      { id: 'q-1', path: 'questions/Apagado.md', source: 'own', title: 'Apagado' },
    ])
    expect([...found.keys()]).toEqual(['q-2'])
    expect(found.get('q-2')?.options).toEqual(['Certo', 'Errado'])
    expect(await readTopic(fs, 'questions/Apagado.md')).toBeNull()
  })
})

describe('answers', () => {
  const one = { question: 'Q', options: ['A', 'B', 'C'], answer: [1] }
  const many = { question: 'Q', options: ['A', 'B', 'C'], answer: [0, 2] }

  it('is right only with exactly the right options', () => {
    expect(isRight(one, [1])).toBe(true)
    expect(isRight(one, [0])).toBe(false)
    expect(isRight(many, [2, 0])).toBe(true)
    expect(isRight(many, [0])).toBe(false)
    expect(isRight(many, [0, 1, 2])).toBe(false)
  })

  it('chooses one option at a time when one is right, several when more are', () => {
    expect(toggleChoice(one, [0], 2)).toEqual([2])
    expect(toggleChoice(many, [0], 2)).toEqual([0, 2])
    expect(toggleChoice(many, [0, 2], 0)).toEqual([2])
    expect(toggleChoice(one, [0], 7)).toEqual([0])
  })

  it('logs a question of the bank by its topic and one of a lesson by its lesson', () => {
    expect(
      answerEvent({ id: 'q-1', path: 'questions/Redes.md', source: 'own', title: 'Redes' }, true),
    ).toEqual({ activity: 'q-1', kind: 'quiz', correct: true, topic: 'questions/Redes.md' })
    expect(
      answerEvent(
        { id: 'q-2', path: 'courses/Go/a.md', source: 'course', title: 'A', lesson: 'L1' },
        false,
      ),
    ).toEqual({ activity: 'q-2', kind: 'quiz', correct: false, lesson: 'L1' })
  })
})

describe('undoing the removal of a question', () => {
  it('saves the text typed in the topic first, and keeps it', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('questions/Redes.md', TOPIC)
    const removed = await removeQuestion(fs, 'questions/Redes.md', 'q-1', {
      question: 'Qual camada roteia?',
      options: ['Enlace', 'Rede'],
      answer: [1],
    })
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    // The topic is open in the editor with a line typed and not saved yet.
    const flushed: string[] = []
    const session = {
      flushPending: async (path?: string) => {
        flushed.push(path ?? '')
        const { text } = await fs.readText('questions/Redes.md')
        await fs.write('questions/Redes.md', `${text}Uma linha nova.\n`)
        return true
      },
    }
    expect(await undoRemoval(session, fs, 'questions/Redes.md', removed.undo)).toBe('appended')
    expect(flushed).toEqual(['questions/Redes.md'])
    const { text } = await fs.readText('questions/Redes.md')
    expect(text).toContain('Uma linha nova.')
    expect(text).toContain('id: q-1')
  })
})
