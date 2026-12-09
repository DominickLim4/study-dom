import { describe, expect, it } from 'vitest'
import {
  QUESTIONS_DIR,
  TRUE_FALSE_OPTIONS,
  affectsQuestions,
  isQuestionTopicPath,
  isTrueFalse,
  topicFileText,
  topicGroups,
  topicTitle,
} from './question-format'

describe('where the question bank lives', () => {
  it('takes every Markdown file under questions/, at any depth, as a topic', () => {
    expect(QUESTIONS_DIR).toBe('questions')
    expect(isQuestionTopicPath('questions/TCP.md')).toBe(true)
    expect(isQuestionTopicPath('questions/Redes/TCP.md')).toBe(true)
    expect(isQuestionTopicPath('Questions/Redes/Camada 4/UDP.MD')).toBe(true)
  })

  it('leaves out other files and anything outside questions/', () => {
    expect(isQuestionTopicPath('questions')).toBe(false)
    expect(isQuestionTopicPath('questions/Redes')).toBe(false)
    expect(isQuestionTopicPath('questions/imagem.png')).toBe(false)
    expect(isQuestionTopicPath('notes/questions/TCP.md')).toBe(false)
    expect(isQuestionTopicPath('questionsx/TCP.md')).toBe(false)
  })

  it('groups a topic by the folders between questions/ and its file', () => {
    expect(topicGroups('questions/TCP.md')).toEqual([])
    expect(topicGroups('questions/Redes/Camada 4/TCP.md')).toEqual(['Redes', 'Camada 4'])
  })

  it('names a topic by its first level-one heading, else by its file', () => {
    expect(
      topicTitle('questions/Redes/tcp.md', [
        { level: 2, text: 'Antes' },
        { level: 1, text: 'TCP e handshake' },
        { level: 1, text: 'Outro' },
      ]),
    ).toBe('TCP e handshake')
    expect(topicTitle('questions/Redes/tcp.md', [{ level: 2, text: 'Seção' }])).toBe('tcp')
    expect(topicTitle('questions/Redes/tcp.md', [{ level: 1, text: '   ' }])).toBe('tcp')
  })

  it('writes a new topic as its title heading and nothing else', () => {
    expect(topicFileText('  Protocolos   de rede ')).toBe('# Protocolos de rede\n')
  })

  it('reads a change to the bank, to a course, to the log or to everything as a change of the bank', () => {
    expect(affectsQuestions(['questions/Redes/TCP.md'])).toBe(true)
    expect(affectsQuestions(['courses/Redes/aula.md'])).toBe(true)
    expect(affectsQuestions(['.studydom/log/pc/2026-12.jsonl'])).toBe(true)
    expect(affectsQuestions([''])).toBe(true)
    expect(affectsQuestions(['notes/a.md', 'flashcards/x/deck.md'])).toBe(false)
  })
})

describe('certo ou errado', () => {
  it('is a quiz whose two options are exactly Certo and Errado', () => {
    expect(TRUE_FALSE_OPTIONS).toEqual(['Certo', 'Errado'])
    expect(isTrueFalse(['Certo', 'Errado'])).toBe(true)
    expect(isTrueFalse(['errado', ' certo '])).toBe(true)
  })

  it('is not any other quiz', () => {
    expect(isTrueFalse(['Certo', 'Errado', 'Talvez'])).toBe(false)
    expect(isTrueFalse(['Certo', 'Certo'])).toBe(false)
    expect(isTrueFalse(['Verdadeiro', 'Falso'])).toBe(false)
    expect(isTrueFalse(['Certo'])).toBe(false)
  })
})
