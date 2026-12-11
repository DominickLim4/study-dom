import { ulid } from 'ulid'
import {
  SOLUTION_LANGS,
  TESTS_LIMITS,
  isJsonValue,
  isValidEntry,
  type JsonValue,
  type SolutionLang,
} from './problem-format'

// The format of activity blocks: fenced code blocks whose language is `quiz`, `exercise` or `card`
// and whose content is YAML. This module holds the format's names, limits and types and writes new
// blocks; it does not load the YAML library, so page code may import it (reading blocks is in
// activities.ts, which does).

export const ACTIVITY_KINDS = ['quiz', 'exercise', 'card'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

/** The prefix of the ids the app gives to each kind of activity: 'q-01J…'. */
export const ACTIVITY_ID_PREFIX: Record<ActivityKind, string> = {
  quiz: 'q',
  exercise: 'e',
  card: 'c',
}

/** The fields of each kind, in the order the app writes them. */
export const ACTIVITY_FIELDS = {
  quiz: ['id', 'question', 'options', 'answer', 'explanation'],
  exercise: ['id', 'prompt', 'lang', 'entry', 'starter', 'cases'],
  card: ['id', 'front', 'back'],
} as const satisfies Record<ActivityKind, readonly string[]>

/**
 * Optional fields of a card that name an image for a side, as written in the block: a path
 * relative to the folder of the file the card is in, inside its `media/` folder (see
 * deck-format.ts for the rules). A side needs its text, its image, or both.
 */
export const CARD_IMAGE_FIELDS = ['front_image', 'back_image'] as const

/** Bounds on one block, far above what a lesson needs and far below a resource attack. */
export const ACTIVITY_LIMITS = {
  /** The YAML of one block, in UTF-8 bytes. */
  maxBlockBytes: 64 * 1024,
  /** Activity blocks read in one note; the rest are reported. */
  maxBlocks: 500,
  maxIdLength: 128,
  /** question, prompt, front, back, explanation, an option. */
  maxTextLength: 4000,
  minOptions: 2,
  maxOptions: 10,
  maxCases: 100,
  maxStarterLength: 64 * 1024,
  /** Aliases one block may expand. */
  maxAliasCount: 100,
  /** An image field of a card, in characters. */
  maxImageRefLength: 512,
} as const

/** An activity id: one word of ASCII letters, digits, '-', '_', '.' and ':', starting with a letter or digit. */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/u

export function isActivityId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= ACTIVITY_LIMITS.maxIdLength &&
    ID_PATTERN.test(value)
  )
}

export interface QuizActivity {
  kind: 'quiz'
  id: string
  question: string
  options: string[]
  /** The indexes of the right options, ascending, at least one. */
  answer: number[]
  /** Written as a list (`answer: [0, 2]`): more than one option may be right. */
  multiple: boolean
  explanation?: string
}

export interface ExerciseCase {
  name?: string
  args: JsonValue[]
  expected: JsonValue
}

export interface ExerciseActivity {
  kind: 'exercise'
  id: string
  prompt: string
  lang: SolutionLang
  entry: string
  starter?: string
  cases: ExerciseCase[]
}

export interface CardActivity {
  kind: 'card'
  id: string
  /** '' when the side is only an image. */
  front: string
  back: string
  /** The `front_image` and `back_image` fields as written (see CARD_IMAGE_FIELDS). */
  frontImage?: string
  backImage?: string
}

export type Activity = QuizActivity | ExerciseActivity | CardActivity

/**
 * Why a block is not a usable activity. `size`: above maxBlockBytes; `yaml`: not readable YAML, or
 * not a set of fields; `shape`: a field is missing or wrong (`where` names it); `id`: no usable id;
 * `duplicate-id`: an earlier block of the note has the same id (the earlier one counts);
 * `unclosed`: the block has no closing fence; `nested`: inside a quote or a list item; `limit`: the
 * note has more than maxBlocks activity blocks.
 */
export interface ActivityProblem {
  code: 'size' | 'yaml' | 'shape' | 'id' | 'duplicate-id' | 'unclosed' | 'nested' | 'limit'
  /** The field, as 'cases.2.args'; '' for the whole block. */
  where: string
  message: string
}

/** A value given to the activity writer that the format cannot hold. */
export class ActivityInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ActivityInputError'
  }
}

/** A new id for an activity of `kind`: its prefix and a ULID. */
export function newActivityId(kind: ActivityKind, now: Date = new Date()): string {
  return `${ACTIVITY_ID_PREFIX[kind]}-${ulid(now.getTime())}`
}

// ---- checks shared by the reader and the writer -------------------------------------------------

export function isActivityText(
  value: unknown,
  max: number = ACTIVITY_LIMITS.maxTextLength,
): boolean {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max
}

/** The right options as a sorted list, or a message saying why `answer` cannot be one. */
export function checkAnswer(answer: unknown, optionCount: number): number[] | string {
  const list: unknown[] = Array.isArray(answer) ? answer : [answer]
  if (list.length === 0) return 'at least one option must be right'
  const indexes = new Set<number>()
  for (const item of list) {
    if (typeof item !== 'number' || !Number.isInteger(item)) {
      return 'answer is the index of an option (0 for the first), or a list of them'
    }
    if (item < 0 || item >= optionCount) {
      return `answer ${String(item)} is not an option (0 to ${String(optionCount - 1)})`
    }
    if (indexes.has(item)) return `answer ${String(item)} is repeated`
    indexes.add(item)
  }
  return [...indexes].sort((a, b) => a - b)
}

/** Why `args` and `expected` cannot be a case of an exercise, or null. */
export function checkCase(args: unknown, expected: unknown): string | null {
  if (!Array.isArray(args)) return 'args is the list of arguments'
  if (args.length > TESTS_LIMITS.maxArgs) {
    return `more than ${String(TESTS_LIMITS.maxArgs)} arguments`
  }
  if (!args.every((arg) => isJsonValue(arg))) return 'an argument is not a JSON value'
  if (expected === undefined || !isJsonValue(expected)) return 'expected is not a JSON value'
  return null
}

/**
 * Text an image field may hold: one line, no control characters, within maxImageRefLength. Whether
 * it names an allowed file is checked where the card's folder is known (deck-format.ts).
 */
export function isImageRefText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    value.length <= ACTIVITY_LIMITS.maxImageRefLength &&
    !/\p{Cc}/u.test(value)
  )
}

export function isExerciseLang(value: unknown): value is SolutionLang {
  return typeof value === 'string' && (SOLUTION_LANGS as readonly string[]).includes(value)
}

// ---- writing ------------------------------------------------------------------------------------

// The writer produces YAML a reader of any YAML 1.2 library reads back exactly, without loading
// one: text that is safe unquoted stays plain; anything else is written as a JSON string, and
// JSON is YAML. Every value stays on one line, so no line of the content can close the fence.

const PLAIN = /^\p{L}[\p{L}\p{N} .,;()?!'/+=_-]*$/u
const RESERVED_WORDS = /^(?:true|false|null|yes|no|on|off|y|n)$/iu

/** `text` as a YAML scalar on one line; in a flow collection a comma would end it, so it is quoted. */
function scalar(text: string, inFlow: boolean): string {
  const safe =
    PLAIN.test(text) &&
    !text.endsWith(' ') &&
    !text.includes('  ') &&
    !RESERVED_WORDS.test(text) &&
    !(inFlow && text.includes(','))
  return safe ? text : JSON.stringify(text)
}

function line(key: string, value: string): string {
  return `${key}: ${value}\n`
}

export interface NewQuiz {
  kind: 'quiz'
  /** A new one when absent. */
  id?: string
  question: string
  options: readonly string[]
  /** One index, or a list when more than one option may be right. */
  answer: number | readonly number[]
  explanation?: string
}

export interface NewCard {
  kind: 'card'
  id?: string
  /** Each side needs its text, its image, or both. */
  front?: string
  back?: string
  /** A path in the `media/` folder beside the file, as 'media/foto.png'. */
  frontImage?: string
  backImage?: string
}

export interface NewExercise {
  kind: 'exercise'
  id?: string
  prompt: string
  lang: SolutionLang
  entry: string
  starter?: string
  cases: readonly ExerciseCase[]
}

export type NewActivity = NewQuiz | NewCard | NewExercise

function requireText(value: string, field: string, max = ACTIVITY_LIMITS.maxTextLength): string {
  if (!isActivityText(value, max)) {
    throw new ActivityInputError(`${field}: text of 1 to ${String(max)} characters is required`)
  }
  return value
}

function blockId(activity: NewActivity, withId: boolean, now: Date): string | null {
  if (!withId) return null
  const id = activity.id ?? newActivityId(activity.kind, now)
  if (!isActivityId(id)) throw new ActivityInputError('id: not an activity id')
  return id
}

/**
 * The YAML content of an activity block, keys in the format's order, ending in a line break. With
 * `withId` false the id line is left out (examples whose ids the importer assigns). Throws
 * ActivityInputError for a value the format cannot hold.
 */
export function activityYaml(
  activity: NewActivity,
  options: { withId?: boolean; now?: Date } = {},
): string {
  const id = blockId(activity, options.withId ?? true, options.now ?? new Date())
  let out = id === null ? '' : line('id', scalar(id, false))
  switch (activity.kind) {
    case 'quiz': {
      out += line('question', scalar(requireText(activity.question, 'question'), false))
      const count = activity.options.length
      if (count < ACTIVITY_LIMITS.minOptions || count > ACTIVITY_LIMITS.maxOptions) {
        throw new ActivityInputError(
          `options: ${String(ACTIVITY_LIMITS.minOptions)} to ${String(ACTIVITY_LIMITS.maxOptions)} are required`,
        )
      }
      const options = activity.options.map((option, index) =>
        scalar(requireText(option, `options.${String(index)}`), true),
      )
      out += line('options', `[${options.join(', ')}]`)
      const answer = checkAnswer(activity.answer, count)
      if (typeof answer === 'string') throw new ActivityInputError(`answer: ${answer}`)
      out += line(
        'answer',
        typeof activity.answer === 'number' ? String(answer[0]) : `[${answer.join(', ')}]`,
      )
      if (activity.explanation !== undefined && activity.explanation.trim() !== '') {
        out += line('explanation', scalar(requireText(activity.explanation, 'explanation'), false))
      }
      return out
    }
    case 'card': {
      const sides = [
        ['front', activity.front, 'front_image', activity.frontImage],
        ['back', activity.back, 'back_image', activity.backImage],
      ] as const
      const images: string[] = []
      for (const [field, text, imageField, image] of sides) {
        const hasText = text !== undefined && text.trim() !== ''
        const hasImage = image !== undefined && image !== ''
        if (!hasText && !hasImage) {
          throw new ActivityInputError(`${field}: text or an image is required`)
        }
        if (hasText) out += line(field, scalar(requireText(text, field), false))
        if (hasImage) {
          if (!isImageRefText(image))
            throw new ActivityInputError(`${imageField}: not an image path`)
          images.push(line(imageField, scalar(image, false)))
        }
      }
      return out + images.join('')
    }
    case 'exercise': {
      out += line('prompt', scalar(requireText(activity.prompt, 'prompt'), false))
      if (!isExerciseLang(activity.lang)) {
        throw new ActivityInputError(`lang: one of ${SOLUTION_LANGS.join(', ')}`)
      }
      out += line('lang', activity.lang)
      if (!isValidEntry(activity.entry)) {
        throw new ActivityInputError(`entry: "${activity.entry}" cannot name a function`)
      }
      out += line('entry', activity.entry)
      if (activity.starter !== undefined && activity.starter !== '') {
        if (activity.starter.length > ACTIVITY_LIMITS.maxStarterLength) {
          throw new ActivityInputError('starter: too long')
        }
        out += line('starter', JSON.stringify(activity.starter))
      }
      if (activity.cases.length < 1 || activity.cases.length > ACTIVITY_LIMITS.maxCases) {
        throw new ActivityInputError(
          `cases: 1 to ${String(ACTIVITY_LIMITS.maxCases)} cases are required`,
        )
      }
      const cases = activity.cases.map((testCase, index) => {
        const problem = checkCase(testCase.args, testCase.expected)
        if (problem !== null) throw new ActivityInputError(`cases.${String(index)}: ${problem}`)
        const name =
          testCase.name === undefined
            ? ''
            : `name: ${scalar(requireText(testCase.name, 'name'), true)}, `
        return `{ ${name}args: ${JSON.stringify(testCase.args)}, expected: ${JSON.stringify(testCase.expected)} }`
      })
      out += line('cases', `[${cases.join(', ')}]`)
      return out
    }
  }
}

/**
 * A whole activity block as the editor inserts it: the opening fence with the kind, the YAML, the
 * closing fence, ending in a line break. A new id is made when `activity.id` is absent.
 */
export function activityBlock(
  activity: NewActivity,
  options: { withId?: boolean; now?: Date } = {},
): string {
  return `\`\`\`${activity.kind}\n${activityYaml(activity, options)}\`\`\`\n`
}
