import { parseDocument } from 'yaml'
import {
  ACTIVITY_KINDS,
  ACTIVITY_LIMITS,
  checkAnswer,
  checkCase,
  isActivityId,
  isActivityText,
  isExerciseLang,
  isImageRefText,
  type Activity,
  type ActivityKind,
  type ActivityProblem,
  type CardActivity,
  type ExerciseCase,
} from './activity-format'
import { isValidEntry, type JsonValue } from './problem-format'
import { scanBody, type Fence } from './scan'

// Reading activity blocks out of a note body. Loads the YAML library: page code reaches it only
// through modules it loads on demand, or through the index worker.

/** An activity block of a note body, as found and checked. */
export interface ActivityBlock {
  kind: ActivityKind
  /** The id written in the block, when it is usable text, even if the block has other problems. */
  id?: string
  /** The activity, when the block is valid; absent whenever `problems` is not empty. */
  activity?: Activity
  problems: ActivityProblem[]
  /** The whole block in the body, from its opening line to the start of the line after it. */
  start: number
  end: number
  /** The YAML between the fences, as written (container indentation included). */
  contentStart: number
  contentEnd: number
  /** 0-based line of the opening fence in the body. */
  line: number
}

/** The activity kind a fence's info string names (its first word, exactly), or null. */
export function activityKindOf(info: string): ActivityKind | null {
  const word = info.split(/[ \t]/u, 1)[0] ?? ''
  return (ACTIVITY_KINDS as readonly string[]).includes(word) ? (word as ActivityKind) : null
}

const encoder = new TextEncoder()

function problem(code: ActivityProblem['code'], where: string, message: string): ActivityProblem {
  return { code, where, message }
}

/** The content of a top-level fence, with up to `indent` spaces of indentation removed per line. */
function fenceContent(body: string, fence: Fence): string {
  const text = body.slice(fence.contentStart, fence.contentEnd)
  if (fence.indent === 0) return text
  const strip = new RegExp(`^ {0,${String(fence.indent)}}`, 'gmu')
  return text.replace(strip, '')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function own(data: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(data, key) ? data[key] : undefined
}

function textField(
  data: Record<string, unknown>,
  key: string,
  problems: ActivityProblem[],
  options: { optional?: boolean; max?: number } = {},
): string | undefined {
  const value = own(data, key)
  if (value === undefined || value === null) {
    if (options.optional !== true) problems.push(problem('shape', key, `${key} is required`))
    return undefined
  }
  if (!isActivityText(value, options.max)) {
    problems.push(
      problem(
        'shape',
        key,
        `${key} must be text of 1 to ${String(options.max ?? ACTIVITY_LIMITS.maxTextLength)} characters`,
      ),
    )
    return undefined
  }
  return value as string
}

function readQuiz(
  data: Record<string, unknown>,
  id: string,
  problems: ActivityProblem[],
): Activity {
  const question = textField(data, 'question', problems) ?? ''
  const rawOptions = own(data, 'options')
  let options: string[] = []
  if (
    !Array.isArray(rawOptions) ||
    rawOptions.length < ACTIVITY_LIMITS.minOptions ||
    rawOptions.length > ACTIVITY_LIMITS.maxOptions
  ) {
    problems.push(
      problem(
        'shape',
        'options',
        `options must be a list of ${String(ACTIVITY_LIMITS.minOptions)} to ${String(ACTIVITY_LIMITS.maxOptions)} answers`,
      ),
    )
  } else {
    rawOptions.forEach((option, index) => {
      if (typeof option === 'number' || typeof option === 'boolean') option = String(option)
      if (!isActivityText(option)) {
        problems.push(problem('shape', `options.${String(index)}`, 'an option must be short text'))
      } else {
        options.push(option as string)
      }
    })
    if (options.length !== rawOptions.length) options = []
  }
  const rawAnswer = own(data, 'answer')
  let answer: number[] = []
  if (rawAnswer === undefined || rawAnswer === null) {
    problems.push(problem('shape', 'answer', 'answer is required'))
  } else if (Array.isArray(rawOptions)) {
    const checked = checkAnswer(rawAnswer, rawOptions.length)
    if (typeof checked === 'string') problems.push(problem('shape', 'answer', checked))
    else answer = checked
  }
  const explanation = textField(data, 'explanation', problems, { optional: true })
  const quiz: Activity = {
    kind: 'quiz',
    id,
    question,
    options,
    answer,
    multiple: Array.isArray(rawAnswer),
  }
  if (explanation !== undefined) quiz.explanation = explanation
  return quiz
}

function imageField(
  data: Record<string, unknown>,
  key: string,
  problems: ActivityProblem[],
): string | undefined {
  const value = own(data, key)
  if (value === undefined || value === null) return undefined
  if (!isImageRefText(value)) {
    problems.push(
      problem(
        'shape',
        key,
        `${key} must be the path of an image on one line, at most ${String(ACTIVITY_LIMITS.maxImageRefLength)} characters`,
      ),
    )
    return undefined
  }
  return value
}

/** A card: each side is its text, its image, or both (an image alone leaves the text ''). */
function readCard(
  data: Record<string, unknown>,
  id: string,
  problems: ActivityProblem[],
): Activity {
  const frontImage = imageField(data, 'front_image', problems)
  const backImage = imageField(data, 'back_image', problems)
  const sideText = (key: 'front' | 'back', image: string | undefined) => {
    const optional = image !== undefined || own(data, `${key}_image`) !== undefined
    const value = own(data, key)
    // A side that has an image may leave its text out, or empty.
    if (optional && (value === undefined || value === null || value === '')) return ''
    return textField(data, key, problems) ?? ''
  }
  const card: CardActivity = {
    kind: 'card',
    id,
    front: sideText('front', frontImage),
    back: sideText('back', backImage),
  }
  if (frontImage !== undefined) card.frontImage = frontImage
  if (backImage !== undefined) card.backImage = backImage
  return card
}

function readExercise(
  data: Record<string, unknown>,
  id: string,
  problems: ActivityProblem[],
): Activity {
  const prompt = textField(data, 'prompt', problems) ?? ''
  const lang = own(data, 'lang')
  if (!isExerciseLang(lang)) problems.push(problem('shape', 'lang', 'lang must be js, ts or py'))
  const entry = own(data, 'entry')
  if (typeof entry !== 'string' || !isValidEntry(entry)) {
    problems.push(
      problem(
        'shape',
        'entry',
        'entry must name a function JavaScript, TypeScript and Python all accept',
      ),
    )
  }
  const starter = textField(data, 'starter', problems, {
    optional: true,
    max: ACTIVITY_LIMITS.maxStarterLength,
  })
  const rawCases = own(data, 'cases')
  const cases: ExerciseCase[] = []
  if (
    !Array.isArray(rawCases) ||
    rawCases.length < 1 ||
    rawCases.length > ACTIVITY_LIMITS.maxCases
  ) {
    problems.push(
      problem(
        'shape',
        'cases',
        `cases must be a list of 1 to ${String(ACTIVITY_LIMITS.maxCases)} cases`,
      ),
    )
  } else {
    rawCases.forEach((item, index) => {
      const where = `cases.${String(index)}`
      if (!isPlainObject(item)) {
        problems.push(problem('shape', where, 'a case is a set of fields: args and expected'))
        return
      }
      const args = own(item, 'args')
      const expected = own(item, 'expected')
      const wrong = checkCase(args, expected)
      if (wrong !== null) {
        problems.push(problem('shape', where, wrong))
        return
      }
      const testCase: ExerciseCase = {
        args: args as JsonValue[],
        expected: expected as JsonValue,
      }
      const name = own(item, 'name')
      if (name !== undefined && name !== null) {
        if (isActivityText(name, 200)) testCase.name = name as string
        else problems.push(problem('shape', `${where}.name`, 'a case name must be short text'))
      }
      cases.push(testCase)
    })
  }
  const exercise: Activity = {
    kind: 'exercise',
    id,
    prompt,
    lang: isExerciseLang(lang) ? lang : 'py',
    entry: typeof entry === 'string' ? entry : '',
    cases,
  }
  if (starter !== undefined) exercise.starter = starter
  return exercise
}

/**
 * Reads the YAML content of one block of `kind`: the activity, or what is wrong with it. Never
 * throws on what the text holds. Fields the format does not know are allowed and ignored.
 */
export function parseActivity(
  kind: ActivityKind,
  yaml: string,
): { activity?: Activity; id?: string; problems: ActivityProblem[] } {
  if (encoder.encode(yaml).length > ACTIVITY_LIMITS.maxBlockBytes) {
    return {
      problems: [problem('size', '', `larger than ${String(ACTIVITY_LIMITS.maxBlockBytes)} bytes`)],
    }
  }
  let data: unknown
  try {
    const document = parseDocument(yaml, { prettyErrors: false })
    const [error] = document.errors
    if (error !== undefined) return { problems: [problem('yaml', '', error.message)] }
    data = document.toJS({ maxAliasCount: ACTIVITY_LIMITS.maxAliasCount })
  } catch (error) {
    return {
      problems: [problem('yaml', '', error instanceof Error ? error.message : String(error))],
    }
  }
  if (!isPlainObject(data)) {
    return { problems: [problem('yaml', '', 'the block is not a set of fields')] }
  }
  const problems: ActivityProblem[] = []
  const rawId = own(data, 'id')
  const id = isActivityId(rawId) ? rawId : undefined
  if (id === undefined) {
    problems.push(
      problem(
        'id',
        'id',
        rawId === undefined || rawId === null
          ? 'id is required'
          : 'id must be one word of letters, digits, "-", "_", "." or ":"',
      ),
    )
  }
  let activity: Activity
  try {
    switch (kind) {
      case 'quiz':
        activity = readQuiz(data, id ?? '', problems)
        break
      case 'card':
        activity = readCard(data, id ?? '', problems)
        break
      case 'exercise':
        activity = readExercise(data, id ?? '', problems)
        break
    }
  } catch (error) {
    // Nothing above should throw; if anything does, the block is still just invalid.
    problems.push(problem('shape', '', error instanceof Error ? error.message : String(error)))
    return id === undefined ? { problems } : { id, problems }
  }
  if (problems.length > 0) return id === undefined ? { problems } : { id, problems }
  return { activity, id: activity.id, problems }
}

function lineOf(body: string, offset: number, from: { offset: number; line: number }): number {
  let line = from.line
  for (let index = from.offset; index < offset; index++) {
    const char = body.charCodeAt(index)
    if (char === 0x0a) line++
    else if (char === 0x0d && body.charCodeAt(index + 1) !== 0x0a) line++
  }
  from.offset = offset
  from.line = line
  return line
}

/**
 * The activity blocks of a note body (without frontmatter), in body order, each checked. Blocks are
 * fenced code blocks whose info string starts with `quiz`, `exercise` or `card`, found by the same
 * scanner as links and tasks, so a block inside another code block is never one. A block inside a
 * quote or a list item, or never closed, is reported, not read. Ids must be unique in the note: a
 * later block with an id already seen is reported as `duplicate-id` and has no activity, so it is
 * never counted twice. Never throws on what the body holds.
 */
export function extractActivities(body: string): ActivityBlock[] {
  const blocks: ActivityBlock[] = []
  const seen = new Set<string>()
  const cursor = { offset: 0, line: 0 }
  for (const fence of scanBody(body).fences) {
    const kind = activityKindOf(fence.info)
    if (kind === null) continue
    const block: ActivityBlock = {
      kind,
      problems: [],
      start: fence.start,
      end: fence.end,
      contentStart: fence.contentStart,
      contentEnd: fence.contentEnd,
      line: lineOf(body, fence.start, cursor),
    }
    blocks.push(block)
    if (blocks.length > ACTIVITY_LIMITS.maxBlocks) {
      block.problems.push(
        problem(
          'limit',
          '',
          `more than ${String(ACTIVITY_LIMITS.maxBlocks)} activities in one note`,
        ),
      )
      continue
    }
    if (fence.depth > 0) {
      block.problems.push(
        problem('nested', '', 'an activity must not be inside a quote or a list item'),
      )
      continue
    }
    if (!fence.closed) {
      block.problems.push(problem('unclosed', '', 'the block has no closing fence'))
      continue
    }
    const parsed = parseActivity(kind, fenceContent(body, fence))
    if (parsed.id !== undefined) block.id = parsed.id
    block.problems.push(...parsed.problems)
    if (parsed.id !== undefined && seen.has(parsed.id)) {
      block.problems.push(
        problem('duplicate-id', 'id', `the id "${parsed.id}" is used by an earlier activity`),
      )
      continue
    }
    if (parsed.id !== undefined) seen.add(parsed.id)
    if (parsed.activity !== undefined && block.problems.length === 0) {
      block.activity = parsed.activity
    }
  }
  return blocks
}
