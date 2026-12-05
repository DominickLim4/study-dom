import { describe, expect, it } from 'vitest'
import { parseActivity } from '@/vault/lazy'
import {
  checkForm,
  emptyForm,
  formOf,
  type ActivityForm,
  type ExerciseForm,
  type QuizForm,
} from './activity-form'

/** The activity the reader reads back from what the form writes. */
function readBack(form: ActivityForm) {
  const { source, errors } = checkForm(form)
  expect(errors).toEqual({})
  if (source === null) throw new Error('no source')
  const read = parseActivity(form.kind, source)
  expect(read.problems).toEqual([])
  return { source, activity: read.activity }
}

const quiz = (patch: Partial<QuizForm> = {}): QuizForm => ({
  ...(emptyForm('quiz') as QuizForm),
  question: 'Qual estrutura guarda a fronteira da busca em largura?',
  options: [
    { key: 'o1', text: 'Uma fila', right: true },
    { key: 'o2', text: 'Uma pilha', right: false },
    { key: 'o3', text: '', right: false },
  ],
  explanation: 'A fila mantém a ordem de chegada.',
  ...patch,
})

describe('a question of multiple choice, by form', () => {
  it('writes the block the reader reads, blank options left out', () => {
    const { activity } = readBack(quiz())
    expect(activity).toMatchObject({
      kind: 'quiz',
      question: 'Qual estrutura guarda a fronteira da busca em largura?',
      options: ['Uma fila', 'Uma pilha'],
      answer: [0],
      multiple: false,
      explanation: 'A fila mantém a ordem de chegada.',
    })
    expect(activity?.id).toMatch(/^q-/)
  })

  it('writes a list of answers when more than one option is right', () => {
    const form = quiz({
      options: [
        { key: 'o1', text: 'Fila', right: true },
        { key: 'o2', text: 'Deque', right: true },
        { key: 'o3', text: 'Pilha', right: false },
      ],
    })
    expect(readBack(form).activity).toMatchObject({ answer: [0, 1], multiple: true })
  })

  it('says what is missing: the question, two options, a right one', () => {
    expect(Object.keys(checkForm(quiz({ question: '  ' })).errors)).toEqual(['question'])
    const one = quiz({ options: [{ key: 'o1', text: 'Só uma', right: true }] })
    expect(Object.keys(checkForm(one).errors)).toEqual(['options'])
    const none = quiz({
      options: [
        { key: 'o1', text: 'A', right: false },
        { key: 'o2', text: 'B', right: false },
      ],
    })
    expect(Object.keys(checkForm(none).errors)).toEqual(['answer'])
    // A right mark on a blank option does not count.
    const blankRight = quiz({
      options: [
        { key: 'o1', text: 'A', right: false },
        { key: 'o2', text: 'B', right: false },
        { key: 'o3', text: ' ', right: true },
      ],
    })
    expect(checkForm(blankRight).source).toBeNull()
  })

  it('reopens on its values and keeps its id, so its answers stay its own', () => {
    const first = readBack(quiz())
    if (first.activity === undefined) throw new Error('unread')
    const form = formOf(first.activity)
    expect(form).toMatchObject({
      kind: 'quiz',
      id: first.activity.id,
      question: 'Qual estrutura guarda a fronteira da busca em largura?',
      explanation: 'A fila mantém a ordem de chegada.',
    })
    expect((form as QuizForm).options.map((option) => [option.text, option.right])).toEqual([
      ['Uma fila', true],
      ['Uma pilha', false],
    ])
    const again = readBack({ ...(form as QuizForm), question: 'Outra pergunta?' })
    expect(again.activity?.id).toBe(first.activity.id)
  })

  it('writes text with the format’s own characters as text, never as structure', () => {
    const form = quiz({
      question: 'O que imprime `print("a: b, c")` # e isto?',
      options: [
        { key: 'o1', text: '[1, 2]', right: true },
        { key: 'o2', text: 'a: b', right: false },
      ],
    })
    expect(readBack(form).activity).toMatchObject({
      question: 'O que imprime `print("a: b, c")` # e isto?',
      options: ['[1, 2]', 'a: b'],
    })
  })
})

describe('a card, by form', () => {
  it('writes front and back, and needs both', () => {
    const form: ActivityForm = { ...emptyForm('card'), kind: 'card', front: 'BFS', back: 'Fila' }
    expect(readBack(form).activity).toMatchObject({ kind: 'card', front: 'BFS', back: 'Fila' })
    const missing: ActivityForm = { ...emptyForm('card'), kind: 'card', front: 'BFS', back: '' }
    expect(Object.keys(checkForm(missing).errors)).toEqual(['back'])
  })

  it('keeps the images of a card it reopens', () => {
    const form = formOf({
      kind: 'card',
      id: 'k-1',
      front: '',
      back: 'Fila',
      frontImage: 'media/grafo.png',
    })
    const { activity } = readBack(form)
    expect(activity).toMatchObject({ id: 'k-1', frontImage: 'media/grafo.png', back: 'Fila' })
  })
})

const exercise = (patch: Partial<ExerciseForm> = {}): ExerciseForm => ({
  ...(emptyForm('exercise') as ExerciseForm),
  prompt: 'Some dois números.',
  lang: 'py',
  entry: 'soma',
  starter: 'def soma(a, b):\n    pass\n',
  cases: [
    { key: 'c1', name: 'positivos', args: '2, 3', expected: '5' },
    { key: 'c2', name: '', args: '[1, 2], -1', expected: '[0, 1]' },
    { key: 'c3', name: '', args: '', expected: '' },
  ],
  ...patch,
})

describe('an exercise, by form', () => {
  it('reads the cases as calls, blank rows left out, and writes what the reader runs', () => {
    const { activity } = readBack(exercise())
    expect(activity).toMatchObject({
      kind: 'exercise',
      prompt: 'Some dois números.',
      lang: 'py',
      entry: 'soma',
      starter: 'def soma(a, b):\n    pass\n',
      cases: [
        { name: 'positivos', args: [2, 3], expected: 5 },
        { args: [[1, 2], -1], expected: [0, 1] },
      ],
    })
  })

  it('points at the cell that is not JSON, and at a function name that cannot be one', () => {
    const form = exercise({
      entry: '2soma',
      cases: [{ key: 'c1', name: '', args: "'a', True", expected: '5' }],
    })
    const { errors, source } = checkForm(form)
    expect(source).toBeNull()
    expect(Object.keys(errors).sort()).toEqual(['case:c1:args', 'entry'])
  })

  it('needs a statement and at least one case', () => {
    const form = exercise({ prompt: '', cases: [] })
    expect(Object.keys(checkForm(form).errors).sort()).toEqual(['cases', 'prompt'])
  })

  it('reopens on its values, cases written as they are typed', () => {
    const first = readBack(exercise())
    if (first.activity === undefined) throw new Error('unread')
    const form = formOf(first.activity) as ExerciseForm
    expect(form.cases.map(({ name, args, expected }) => [name, args, expected])).toEqual([
      ['positivos', '2, 3', '5'],
      ['', '[1, 2], -1', '[0, 1]'],
    ])
    expect(readBack(form).source).toBe(first.source)
  })
})
