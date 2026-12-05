import {
  ACTIVITY_LIMITS,
  ActivityInputError,
  activityYaml,
  checkCase,
  isActivityText,
  isValidEntry,
  type Activity,
  type ActivityKind,
  type ExerciseCase,
  type JsonValue,
  type NewActivity,
  type SolutionLang,
} from '@/vault'
import { parseActivity } from '@/vault/lazy'
import { writerStrings } from './strings'

// An activity as its form holds it, and how a form becomes the block the reader reads. Pure: the
// block is written by the vault's activity writer (the slash menu's), and read back with the
// reader's own rules before it is offered, so the form never inserts a block the lesson cannot use.

const text = writerStrings.errors

export interface OptionRow {
  /** Stable for the screen (keys, focus); not written. */
  key: string
  text: string
  right: boolean
}

export interface QuizForm {
  kind: 'quiz'
  /** The id of the block being edited (kept, so its answers stay its own); absent for a new one. */
  id?: string
  question: string
  options: OptionRow[]
  explanation: string
}

export interface CardForm {
  kind: 'card'
  id?: string
  front: string
  back: string
  /** Images of a card written elsewhere, kept as they are. */
  frontImage?: string
  backImage?: string
}

export interface CaseRow {
  key: string
  name: string
  /** The arguments as in a call, without the brackets: '[2, 7], 9'. */
  args: string
  expected: string
}

export interface ExerciseForm {
  kind: 'exercise'
  id?: string
  prompt: string
  lang: SolutionLang
  entry: string
  starter: string
  cases: CaseRow[]
}

export type ActivityForm = QuizForm | CardForm | ExerciseForm

/** Messages by field: 'question', 'options', 'answer', 'case:<key>:args', and so on. */
export type FormErrors = Record<string, string>

let keys = 0
/** A key for a new row of a form. */
export function rowKey(prefix: string): string {
  keys += 1
  return `${prefix}${String(keys)}`
}

export function emptyForm(kind: ActivityKind): ActivityForm {
  switch (kind) {
    case 'quiz':
      return {
        kind,
        question: '',
        options: [
          { key: rowKey('o'), text: '', right: true },
          { key: rowKey('o'), text: '', right: false },
        ],
        explanation: '',
      }
    case 'card':
      return { kind, front: '', back: '' }
    case 'exercise':
      return {
        kind,
        prompt: '',
        lang: 'py',
        entry: '',
        starter: '',
        cases: [{ key: rowKey('c'), name: '', args: '', expected: '' }],
      }
  }
}

/** A value as the person would type it back: JSON, with a space after each comma. */
function typed(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(typed).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value).map(
      ([key, item]) => `${JSON.stringify(key)}: ${typed(item)}`,
    )
    return `{${fields.join(', ')}}`
  }
  return JSON.stringify(value)
}

/** The form of an activity read from a lesson, to edit it. */
export function formOf(activity: Activity): ActivityForm {
  switch (activity.kind) {
    case 'quiz':
      return {
        kind: 'quiz',
        id: activity.id,
        question: activity.question,
        options: activity.options.map((option, index) => ({
          key: rowKey('o'),
          text: option,
          right: activity.answer.includes(index),
        })),
        explanation: activity.explanation ?? '',
      }
    case 'card':
      return {
        kind: 'card',
        id: activity.id,
        front: activity.front,
        back: activity.back,
        ...(activity.frontImage === undefined ? {} : { frontImage: activity.frontImage }),
        ...(activity.backImage === undefined ? {} : { backImage: activity.backImage }),
      }
    case 'exercise':
      return {
        kind: 'exercise',
        id: activity.id,
        prompt: activity.prompt,
        lang: activity.lang,
        entry: activity.entry,
        starter: activity.starter ?? '',
        cases: activity.cases.map((item) => ({
          key: rowKey('c'),
          name: item.name ?? '',
          args: item.args.map(typed).join(', '),
          expected: typed(item.expected),
        })),
      }
  }
}

function needsText(value: string): boolean {
  return !isActivityText(value.trim(), ACTIVITY_LIMITS.maxTextLength)
}

type Read<T> = { ok: true; value: T } | { ok: false; message: string }

/** Why `value` is not JSON, in words a person can act on. */
function jsonProblem(value: string): string {
  if (/(^|[\s[{:,])'/u.test(value)) return text.quotes
  if (/\b(True|False|None)\b/u.test(value)) return text.python
  return text.json
}

function readJson(value: string): Read<unknown> {
  try {
    return { ok: true, value: JSON.parse(value) as unknown }
  } catch {
    return { ok: false, message: jsonProblem(value) }
  }
}

function isBlankRow(row: CaseRow): boolean {
  return row.name.trim() === '' && row.args.trim() === '' && row.expected.trim() === ''
}

/** The activity the form describes, with its messages; null when a field must be fixed. */
function activityOf(form: ActivityForm, errors: FormErrors): NewActivity | null {
  const id = form.id === undefined ? {} : { id: form.id }
  switch (form.kind) {
    case 'quiz': {
      if (needsText(form.question)) errors['question'] = text.text
      const filled = form.options.filter((option) => option.text.trim() !== '')
      for (const option of filled) {
        if (needsText(option.text)) errors[`option:${option.key}`] = text.text
      }
      if (filled.length < ACTIVITY_LIMITS.minOptions) errors['options'] = text.options
      else if (filled.length > ACTIVITY_LIMITS.maxOptions) errors['options'] = text.tooMany
      const answer = filled.flatMap((option, index) => (option.right ? [index] : []))
      if (errors['options'] === undefined && answer.length === 0) errors['answer'] = text.answer
      if (form.explanation.trim() !== '' && needsText(form.explanation)) {
        errors['explanation'] = text.text
      }
      if (Object.keys(errors).length > 0) return null
      return {
        kind: 'quiz',
        ...id,
        question: form.question.trim(),
        options: filled.map((option) => option.text.trim()),
        answer: answer.length === 1 ? (answer[0] ?? 0) : answer,
        ...(form.explanation.trim() === '' ? {} : { explanation: form.explanation.trim() }),
      }
    }
    case 'card': {
      const sides = [
        ['front', form.front, form.frontImage],
        ['back', form.back, form.backImage],
      ] as const
      for (const [field, value, image] of sides) {
        const blank = value.trim() === ''
        if ((blank && image === undefined) || (!blank && needsText(value)))
          errors[field] = text.text
      }
      if (Object.keys(errors).length > 0) return null
      return {
        kind: 'card',
        ...id,
        ...(form.front.trim() === '' ? {} : { front: form.front.trim() }),
        ...(form.back.trim() === '' ? {} : { back: form.back.trim() }),
        ...(form.frontImage === undefined ? {} : { frontImage: form.frontImage }),
        ...(form.backImage === undefined ? {} : { backImage: form.backImage }),
      }
    }
    case 'exercise': {
      if (needsText(form.prompt)) errors['prompt'] = text.text
      if (!isValidEntry(form.entry.trim())) errors['entry'] = text.entry
      if (form.starter.length > ACTIVITY_LIMITS.maxStarterLength) errors['starter'] = text.starter
      const rows = form.cases.filter((row) => !isBlankRow(row))
      if (rows.length === 0) errors['cases'] = text.cases
      else if (rows.length > ACTIVITY_LIMITS.maxCases) errors['cases'] = text.tooManyCases
      const cases: ExerciseCase[] = []
      for (const row of rows) {
        const args = readJson(`[${row.args}]`)
        if (!args.ok) errors[`case:${row.key}:args`] = args.message
        const expected =
          row.expected.trim() === ''
            ? ({ ok: false, message: text.empty } as const)
            : readJson(row.expected)
        if (!expected.ok) errors[`case:${row.key}:expected`] = expected.message
        const name = row.name.trim()
        if (name !== '' && needsText(name)) errors[`case:${row.key}:name`] = text.name
        if (!args.ok || !expected.ok) continue
        const problem = checkCase(args.value, expected.value)
        if (problem !== null) {
          errors[`case:${row.key}:args`] = text.json
          continue
        }
        cases.push({
          ...(name === '' ? {} : { name }),
          args: args.value as JsonValue[],
          expected: expected.value as JsonValue,
        })
      }
      if (Object.keys(errors).length > 0) return null
      return {
        kind: 'exercise',
        ...id,
        prompt: form.prompt.trim(),
        lang: form.lang,
        entry: form.entry.trim(),
        ...(form.starter === '' ? {} : { starter: form.starter }),
        cases,
      }
    }
  }
}

/**
 * Checks the form. When it is right, `source` is the block's text (without its fences) as the
 * vault's writer writes it, already read back by the reader's rules; otherwise null, with a
 * message for each field to fix.
 */
export function checkForm(form: ActivityForm): { errors: FormErrors; source: string | null } {
  const errors: FormErrors = {}
  const activity = activityOf(form, errors)
  if (activity === null) return { errors, source: null }
  let source: string
  try {
    source = activityYaml(activity).replace(/\n$/u, '')
  } catch (error) {
    if (!(error instanceof ActivityInputError)) throw error
    return { errors: { block: text.block }, source: null }
  }
  const read = parseActivity(form.kind, source)
  if (read.activity === undefined || read.problems.length > 0) {
    return { errors: { block: text.block }, source: null }
  }
  return { errors, source }
}
