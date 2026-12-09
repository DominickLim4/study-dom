import { describe, expect, it } from 'vitest'
import { checkQuestionForm, emptyQuestionForm, formOfQuestion, type QuestionForm } from './form'

function choice(over: Partial<QuestionForm> = {}): QuestionForm {
  return {
    ...emptyQuestionForm('choice'),
    question: 'Qual camada roteia pacotes?',
    options: [
      { key: 'a', text: 'Enlace', right: false },
      { key: 'b', text: 'Rede', right: true },
      { key: 'c', text: '', right: false },
    ],
    ...over,
  }
}

describe('checkQuestionForm', () => {
  it('gives the question as the vault writes it, blank options left out', () => {
    expect(checkQuestionForm(choice({ explanation: '  O IP fica na camada de rede. ' }))).toEqual({
      errors: {},
      content: {
        question: 'Qual camada roteia pacotes?',
        options: ['Enlace', 'Rede'],
        answer: [1],
        explanation: 'O IP fica na camada de rede.',
      },
    })
  })

  it('allows more than one right option', () => {
    const form = choice({
      options: [
        { key: 'a', text: 'TCP', right: true },
        { key: 'b', text: 'UDP', right: true },
        { key: 'c', text: 'IP', right: false },
      ],
    })
    expect(checkQuestionForm(form).content?.answer).toEqual([0, 1])
  })

  it('asks for a question, two options, at most ten, and a right one', () => {
    expect(checkQuestionForm(choice({ question: '  ' })).errors).toHaveProperty('question')
    const one = choice({ options: [{ key: 'a', text: 'Só', right: true }] })
    expect(checkQuestionForm(one).errors).toHaveProperty('options')
    const eleven = choice({
      options: Array.from({ length: 11 }, (_, index) => ({
        key: String(index),
        text: `Opção ${String(index)}`,
        right: index === 0,
      })),
    })
    expect(checkQuestionForm(eleven).errors).toHaveProperty('options')
    const none = choice({
      options: [
        { key: 'a', text: 'A', right: false },
        { key: 'b', text: 'B', right: false },
      ],
    })
    const refused = checkQuestionForm(none)
    expect(refused.content).toBeNull()
    expect(Object.keys(refused.errors)).toEqual(['answer'])
  })

  it('writes a true-or-false question with the options Certo and Errado', () => {
    const form: QuestionForm = {
      ...emptyQuestionForm('truefalse'),
      question: 'TCP garante a entrega.',
      truth: 'false',
    }
    expect(checkQuestionForm(form).content).toEqual({
      question: 'TCP garante a entrega.',
      options: ['Certo', 'Errado'],
      answer: [1],
    })
    expect(checkQuestionForm({ ...form, truth: null }).errors).toHaveProperty('answer')
  })
})

describe('formOfQuestion', () => {
  it('opens a Certo/Errado question as one, whatever the order of its options', () => {
    expect(
      formOfQuestion({ question: 'X', options: ['Errado', 'Certo'], answer: [1] }),
    ).toMatchObject({ kind: 'truefalse', truth: 'true' })
    const form = formOfQuestion({
      question: 'Y',
      options: ['A', 'B'],
      answer: [0],
      explanation: 'E',
    })
    expect(form).toMatchObject({ kind: 'choice', question: 'Y', explanation: 'E' })
    expect(form.options.map((option) => [option.text, option.right])).toEqual([
      ['A', true],
      ['B', false],
    ])
  })

  it('comes back unchanged through the form', () => {
    const content = { question: 'Z', options: ['Errado', 'Certo'], answer: [0] }
    expect(checkQuestionForm(formOfQuestion(content)).content).toEqual({
      question: 'Z',
      options: ['Certo', 'Errado'],
      answer: [1],
    })
  })
})
