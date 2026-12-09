import {
  ACTIVITY_LIMITS,
  TRUE_FALSE_OPTIONS,
  activityYaml,
  isActivityText,
  isTrueFalse,
} from '@/vault'
import { parseActivity, type QuestionContent } from '@/vault/lazy'
import { questionsStrings } from './strings'

// A question as its form holds it, and how the form becomes the quiz block the vault writes. The
// block is checked with the vault's own writer and reader before it is offered, so the form never
// saves a question the area or a lesson could not read.

const text = questionsStrings.form.errors

export type QuestionKind = 'choice' | 'truefalse'

export interface OptionRow {
  /** Stable for the screen (keys, focus); not written. */
  key: string
  text: string
  right: boolean
}

export interface QuestionForm {
  kind: QuestionKind
  question: string
  /** Multiple choice: the options, blank ones left out when saved. */
  options: OptionRow[]
  /** Certo ou errado: which one is right; null until chosen. */
  truth: 'true' | 'false' | null
  explanation: string
}

/** Messages by field: 'question', 'options', 'answer', 'option:<key>', 'explanation', 'block'. */
export type QuestionErrors = Record<string, string>

let keys = 0
export function rowKey(): string {
  keys += 1
  return `o${String(keys)}`
}

export function emptyQuestionForm(kind: QuestionKind): QuestionForm {
  return {
    kind,
    question: '',
    options: [
      { key: rowKey(), text: '', right: false },
      { key: rowKey(), text: '', right: false },
      { key: rowKey(), text: '', right: false },
      { key: rowKey(), text: '', right: false },
    ],
    truth: null,
    explanation: '',
  }
}

/** The form of a question read from a file, to edit it. */
export function formOfQuestion(content: QuestionContent): QuestionForm {
  if (isTrueFalse(content.options)) {
    const right = content.options[content.answer[0] ?? 0] ?? ''
    return {
      ...emptyQuestionForm('truefalse'),
      question: content.question,
      truth: right.trim().toLocaleLowerCase('pt-BR') === 'certo' ? 'true' : 'false',
      explanation: content.explanation ?? '',
    }
  }
  return {
    kind: 'choice',
    question: content.question,
    options: content.options.map((option, index) => ({
      key: rowKey(),
      text: option,
      right: content.answer.includes(index),
    })),
    truth: null,
    explanation: content.explanation ?? '',
  }
}

function needsText(value: string): boolean {
  return !isActivityText(value.trim(), ACTIVITY_LIMITS.maxTextLength)
}

function contentOf(form: QuestionForm, errors: QuestionErrors): QuestionContent | null {
  if (needsText(form.question)) errors['question'] = text.question
  let options: string[]
  let answer: number[]
  if (form.kind === 'truefalse') {
    options = [...TRUE_FALSE_OPTIONS]
    answer = form.truth === null ? [] : [form.truth === 'true' ? 0 : 1]
    if (form.truth === null) errors['answer'] = text.truth
  } else {
    const filled = form.options.filter((option) => option.text.trim() !== '')
    for (const option of filled) {
      if (needsText(option.text)) errors[`option:${option.key}`] = text.option
    }
    if (filled.length < ACTIVITY_LIMITS.minOptions) errors['options'] = text.options
    else if (filled.length > ACTIVITY_LIMITS.maxOptions) errors['options'] = text.tooMany
    options = filled.map((option) => option.text.trim())
    answer = filled.flatMap((option, index) => (option.right ? [index] : []))
    if (errors['options'] === undefined && answer.length === 0) errors['answer'] = text.answer
  }
  const explanation = form.explanation.trim()
  if (explanation !== '' && needsText(explanation)) errors['explanation'] = text.explanation
  if (Object.keys(errors).length > 0) return null
  return {
    question: form.question.trim(),
    options,
    answer,
    ...(explanation === '' ? {} : { explanation }),
  }
}

/**
 * Checks the form: the question when it is right (already written and read back as the vault
 * does), otherwise null with a message for each field to fix.
 */
export function checkQuestionForm(form: QuestionForm): {
  errors: QuestionErrors
  content: QuestionContent | null
} {
  const errors: QuestionErrors = {}
  const content = contentOf(form, errors)
  if (content === null) return { errors, content: null }
  let source: string
  try {
    source = activityYaml({
      kind: 'quiz',
      id: 'q-checked',
      question: content.question,
      options: content.options,
      answer: content.answer.length === 1 ? (content.answer[0] ?? 0) : content.answer,
      ...(content.explanation === undefined ? {} : { explanation: content.explanation }),
    })
  } catch {
    return { errors: { block: text.block }, content: null }
  }
  const read = parseActivity('quiz', source)
  if (read.activity === undefined || read.problems.length > 0) {
    return { errors: { block: text.block }, content: null }
  }
  return { errors, content }
}
