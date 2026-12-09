import {
  isVaultFsError,
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { isMap, parseDocument } from 'yaml'
import { activityKindOf, extractActivities, parseActivity, type ActivityBlock } from './activities'
import {
  ActivityInputError,
  activityBlock,
  newActivityId,
  type ActivityProblem,
  type QuizActivity,
} from './activity-format'
import { createWithUniqueName, folderName, noteFileName } from './names'
import { splitFrontmatter } from './notes'
import { joinPath } from './paths'
import { QUESTIONS_DIR, QUESTION_LIMITS, topicFileText } from './question-format'
import { scanBody } from './scan'
import { discardTrashItem, keepPreviousVersion } from './trash'

// The question bank's files: reading the quizzes of a topic (or of a lesson, which holds the same
// blocks), creating topics, and adding, changing and removing one question at a time without
// touching anything else in the file; and reading questions pasted from elsewhere. Loads the YAML
// library: page code reaches it only through modules it loads on demand (@/vault/lazy).

/** What a question says, as the screens show and edit it. */
export interface QuestionContent {
  question: string
  options: string[]
  /** The indexes of the right options, ascending, at least one. */
  answer: number[]
  explanation?: string
}

/** A valid quiz of a file: its id, its content and the 0-based line of its block in the body. */
export interface TopicQuestion {
  id: string
  line: number
  content: QuestionContent
}

/** A quiz block that cannot be used, with its line, its id when it has one, and the first reason. */
export interface BrokenQuestion {
  line: number
  id?: string
  message: string
}

/** A value given to a writer of the bank that the format cannot hold, or a place it refuses. */
export class QuestionInputError extends Error {
  /** title: the topic's title; place: its subjects; question: a question; block: a read-back failed. */
  readonly code: 'title' | 'place' | 'question' | 'block'

  constructor(code: QuestionInputError['code'], message: string) {
    super(message)
    this.name = 'QuestionInputError'
    this.code = code
  }
}

function contentOf(quiz: QuizActivity): QuestionContent {
  const content: QuestionContent = {
    question: quiz.question,
    options: [...quiz.options],
    answer: [...quiz.answer],
  }
  if (quiz.explanation !== undefined) content.explanation = quiz.explanation
  return content
}

function sameContent(a: QuestionContent, b: QuestionContent): boolean {
  return (
    a.question === b.question &&
    (a.explanation ?? '') === (b.explanation ?? '') &&
    a.options.length === b.options.length &&
    a.options.every((option, index) => option === b.options[index]) &&
    a.answer.length === b.answer.length &&
    a.answer.every((index, at) => index === b.answer[at])
  )
}

function describeProblem(problem: ActivityProblem | undefined): string {
  if (problem === undefined) return 'the block cannot be read'
  return problem.where === '' ? problem.message : `${problem.where}: ${problem.message}`
}

type QuizBlock = ActivityBlock & { activity: QuizActivity }

function quizBlocks(body: string): QuizBlock[] {
  return extractActivities(body).filter(
    (block): block is QuizBlock => block.kind === 'quiz' && block.activity?.kind === 'quiz',
  )
}

/**
 * The quizzes of a topic's or a lesson's text, in file order: each valid one with its id, line
 * and content; each quiz block that cannot be used with its line and first reason. Cards and
 * exercises are left out. Never throws on what the text holds.
 */
export function readTopicQuestions(text: string): {
  questions: TopicQuestion[]
  broken: BrokenQuestion[]
} {
  const questions: TopicQuestion[] = []
  const broken: BrokenQuestion[] = []
  for (const block of extractActivities(splitFrontmatter(text).body)) {
    if (block.kind !== 'quiz') continue
    if (block.activity?.kind === 'quiz') {
      questions.push({
        id: block.activity.id,
        line: block.line,
        content: contentOf(block.activity),
      })
      continue
    }
    const item: BrokenQuestion = { line: block.line, message: describeProblem(block.problems[0]) }
    if (block.id !== undefined) item.id = block.id
    broken.push(item)
  }
  return { questions, broken }
}

// ---- topics -------------------------------------------------------------------------------------

export interface NewTopic {
  title: string
  /** The subjects above it, outermost first: ['Redes', 'Camada 4']. Each is cleaned as a folder. */
  groups: readonly string[]
}

/**
 * Creates a topic: `questions/<groups>/<title>.md` holding its title as a heading (numbered when
 * the name is taken; never written over anything). Throws QuestionInputError for a title without
 * text or too long, or too many subjects; VaultFsError('invalid-path') for a name with no usable
 * character.
 */
export async function createQuestionTopic(
  fs: VaultFS,
  topic: NewTopic,
): Promise<{ path: VaultPath; stat: Stat }> {
  const title = topic.title.replace(/\s+/gu, ' ').trim()
  if (title === '' || title.length > QUESTION_LIMITS.maxTitleLength) {
    throw new QuestionInputError('title', 'a title of 1 to 200 characters is required')
  }
  if (topic.groups.length > QUESTION_LIMITS.maxGroupDepth) {
    throw new QuestionInputError('place', 'too many subjects one inside another')
  }
  const folders = topic.groups.map((group) => {
    const name = folderName(group)
    if (name === null) {
      throw new VaultFsError('invalid-path', QUESTIONS_DIR, {
        detail: 'a subject has no character a folder name can hold',
      })
    }
    return name
  })
  const file = noteFileName(title)
  if (file === null) {
    throw new VaultFsError('invalid-path', QUESTIONS_DIR, {
      detail: 'the title has no character a file name can hold',
    })
  }
  const dir = joinPath(QUESTIONS_DIR, ...folders)
  const text = topicFileText(title)
  return createWithUniqueName(fs, dir, { stem: file.slice(0, -3), ext: '.md' }, async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, stat }
  })
}

// ---- one question at a time ---------------------------------------------------------------------

/** Tries made when the file changes between reading it and writing it. */
const MAX_TRIES = 5

type Edit<T> = { write: string } | { stop: T }

/**
 * Reads the file, applies `edit` and writes the result over exactly the version read; when the
 * file changed in between, reads it again and lets `edit` decide again from what it holds now, so
 * a change made elsewhere is never written over. `before` runs with the text read, just before it
 * is replaced (to keep a copy of it); what it returns undoes it, and runs when that write fails,
 * so only the version actually replaced is kept. Null when there is no file at `path`.
 */
async function editFile<T>(
  fs: VaultFS,
  path: VaultPath,
  edit: (text: string) => Edit<T>,
  before?: (text: string) => Promise<() => Promise<void>>,
): Promise<{ text: string; stat: Stat; replaced: string } | { stop: T } | null> {
  for (let attempt = 1; ; attempt++) {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return null
      throw error
    }
    const outcome = edit(read.text)
    if ('stop' in outcome) return outcome
    if (outcome.write === read.text) return { ...read, replaced: read.text }
    const undo = before === undefined ? undefined : await before(read.text)
    try {
      const stat = await fs.write(path, outcome.write, { ifUnchanged: read.stat })
      return { text: outcome.write, stat, replaced: read.text }
    } catch (error) {
      if (undo !== undefined) await undo()
      if (isVaultFsError(error, 'not-found')) return null
      const retry = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!retry || attempt >= MAX_TRIES) throw error
    }
  }
}

function lineBreakOf(text: string): string {
  const newline = text.indexOf('\n')
  return newline > 0 && text[newline - 1] === '\r' ? '\r\n' : '\n'
}

/** Where the body starts in the file. */
function bodyOffset(text: string): number {
  return text.length - splitFrontmatter(text).body.length
}

/** The whole block of a question as the writer writes it, with `eol` line breaks. */
function questionBlock(id: string, content: QuestionContent, eol: string): string {
  try {
    const block = activityBlock({
      kind: 'quiz',
      id,
      question: content.question,
      options: content.options,
      answer: content.answer.length === 1 ? (content.answer[0] ?? -1) : content.answer,
      ...(content.explanation === undefined ? {} : { explanation: content.explanation }),
    })
    return block.replaceAll('\n', eol)
  } catch (error) {
    if (error instanceof ActivityInputError) throw new QuestionInputError('question', error.message)
    throw error
  }
}

/** True when the body's valid quizzes are exactly `expected` (by id and content), in order. */
function quizzesAre(body: string, expected: readonly { id: string; content: QuestionContent }[]) {
  const quizzes = quizBlocks(body)
  return (
    quizzes.length === expected.length &&
    quizzes.every((block, index) => {
      const want = expected[index]
      return want?.id === block.activity.id && sameContent(contentOf(block.activity), want.content)
    })
  )
}

function listed(body: string): { id: string; content: QuestionContent }[] {
  return quizBlocks(body).map((block) => ({
    id: block.activity.id,
    content: contentOf(block.activity),
  }))
}

/** `block` at the end of `text`, after a blank line when the text has anything. */
function appended(text: string, block: string, eol: string): string {
  let next = text
  if (next !== '' && !next.endsWith('\n')) next += eol
  if (splitFrontmatter(next).body.trim() !== '' && !next.endsWith(`${eol}${eol}`)) next += eol
  return next + block
}

export type AddQuestionsResult =
  { kind: 'saved'; ids: string[]; stat: Stat } | { kind: 'missing-file' }

/**
 * Adds questions at the end of the topic (or any note), each as a new quiz block with a new id,
 * after a blank line. Nothing else in the file changes. Throws QuestionInputError('question') for
 * a question the format cannot hold, before anything is written.
 */
export async function addQuestions(
  fs: VaultFS,
  path: VaultPath,
  questions: readonly QuestionContent[],
  now: Date = new Date(),
): Promise<AddQuestionsResult> {
  const ids = questions.map(() => newActivityId('quiz', now))
  // Every question is checked before the file is read.
  questions.forEach((content, index) => questionBlock(ids[index] ?? '', content, '\n'))
  const result = await editFile<never>(fs, path, (text) => {
    const eol = lineBreakOf(text)
    const before = listed(splitFrontmatter(text).body)
    let next = text
    questions.forEach((content, index) => {
      next = appended(next, questionBlock(ids[index] ?? '', content, eol), eol)
    })
    const added = questions.map((content, index) => ({ id: ids[index] ?? '', content }))
    if (!quizzesAre(splitFrontmatter(next).body, [...before, ...added])) {
      throw new QuestionInputError('block', 'the questions would not read back as written')
    }
    return { write: next }
  })
  if (result === null) return { kind: 'missing-file' }
  if ('stop' in result) return { kind: 'missing-file' }
  return { kind: 'saved', ids, stat: result.stat }
}

/**
 * The outcome of changing or removing one question. `missing-file`: no file at the path;
 * `missing-question`: no valid quiz with that id in it now; `question-changed`: the question is
 * not what the screen showed (`current` is what it is now). Nothing was written in those three.
 */
export type QuestionResult =
  | { kind: 'saved'; stat: Stat }
  | { kind: 'missing-file' }
  | { kind: 'missing-question' }
  | { kind: 'question-changed'; current: QuestionContent }

type QuestionStop = Exclude<QuestionResult, { kind: 'saved' | 'missing-file' }>

function findQuestion(
  body: string,
  id: string,
  expect: QuestionContent,
): { block: QuizBlock; blocks: QuizBlock[] } | { stop: QuestionStop } {
  const blocks = quizBlocks(body)
  const block = blocks.find((candidate) => candidate.activity.id === id)
  if (block === undefined) return { stop: { kind: 'missing-question' } }
  const current = contentOf(block.activity)
  if (!sameContent(current, expect)) return { stop: { kind: 'question-changed', current } }
  return { block, blocks }
}

/**
 * Changes one question, found by `id`, rewriting only its block from `content` (its id kept, so
 * its answers stay its own; other keys written in that block are dropped). `expect` is the
 * question as the screen showed it: if the file holds something else for it now, nothing is
 * written. Call `flushPending` for the path first when it may be open in the editor.
 */
export async function updateQuestion(
  fs: VaultFS,
  path: VaultPath,
  id: string,
  content: QuestionContent,
  expect: QuestionContent,
): Promise<QuestionResult> {
  questionBlock(id, content, '\n')
  const result = await editFile<QuestionStop>(fs, path, (text) => {
    const offset = bodyOffset(text)
    const body = text.slice(offset)
    const found = findQuestion(body, id, expect)
    if ('stop' in found) return found
    const { block, blocks } = found
    const eol = lineBreakOf(text)
    const written = questionBlock(id, content, eol)
    // The block's last line break is the file's; a block at the very end without one keeps none.
    const ending = body.slice(block.start, block.end).endsWith('\n') ? '' : eol
    const replacement = ending === '' ? written : written.slice(0, -eol.length)
    const next = text.slice(0, offset + block.start) + replacement + text.slice(offset + block.end)
    const expected = blocks.map((item) =>
      item === block
        ? { id, content }
        : { id: item.activity.id, content: contentOf(item.activity) },
    )
    if (!quizzesAre(splitFrontmatter(next).body, expected)) {
      throw new QuestionInputError('block', 'the question would not read back as written')
    }
    return { write: next }
  })
  if (result === null) return { kind: 'missing-file' }
  if ('stop' in result) return result.stop
  return { kind: 'saved', stat: result.stat }
}

/** What undoing a removal needs: the question's block, and the file's text before and after. */
export interface RemovedQuestion {
  id: string
  block: string
  before: string
  after: string
  /** The trash item holding the file as it was before the removal. */
  trashId: string
}

export type RemoveQuestionResult =
  { kind: 'saved'; stat: Stat; undo: RemovedQuestion } | Exclude<QuestionResult, { kind: 'saved' }>

/**
 * Removes one question, found by `id`: its whole block and the blank line before it. The file as
 * it was is kept in the trash first (a previous version, see keepPreviousVersion), so the
 * question can always be brought back; `undo` puts it back while the toast is up. `expect` as
 * for updateQuestion. The question's answers stay in the log.
 */
export async function removeQuestion(
  fs: VaultFS,
  path: VaultPath,
  id: string,
  expect: QuestionContent,
  now: Date = new Date(),
): Promise<RemoveQuestionResult> {
  let trashId = ''
  let block = ''
  const result = await editFile<QuestionStop>(
    fs,
    path,
    (text) => {
      const offset = bodyOffset(text)
      const body = text.slice(offset)
      const found = findQuestion(body, id, expect)
      if ('stop' in found) return found
      const target = found.block
      let start = offset + target.start
      const blank = /(?:\r?\n)(\r?\n)$/u.exec(text.slice(0, start))
      if (blank !== null && start - (blank[1]?.length ?? 0) >= offset) {
        start -= blank[1]?.length ?? 0
      }
      block = text.slice(offset + target.start, offset + target.end)
      const next = text.slice(0, start) + text.slice(offset + target.end)
      const expected = found.blocks
        .filter((item) => item !== target)
        .map((item) => ({ id: item.activity.id, content: contentOf(item.activity) }))
      if (!quizzesAre(splitFrontmatter(next).body, expected)) {
        throw new QuestionInputError(
          'block',
          'the other questions would not read back as they were',
        )
      }
      return { write: next }
    },
    async (text) => {
      const kept = (await keepPreviousVersion(fs, path, text, now)).id
      trashId = kept
      return () => discardTrashItem(fs, kept)
    },
  )
  if (result === null) return { kind: 'missing-file' }
  if ('stop' in result) return result.stop
  return {
    kind: 'saved',
    stat: result.stat,
    undo: { id, block, before: result.replaced, after: result.text, trashId },
  }
}

/**
 * Brings back a removed question. `restored`: the file had not changed since, and is back exactly
 * as it was (the trash copy is then dropped); `appended`: it had, and the question's block went
 * to its end; `present`: a quiz with that id is in the file already; `missing-file`: the topic is
 * gone (the trash copy stays).
 */
export async function undoRemoveQuestion(
  fs: VaultFS,
  path: VaultPath,
  removed: RemovedQuestion,
): Promise<'restored' | 'appended' | 'present' | 'missing-file'> {
  let outcome = 'appended' as 'restored' | 'appended'
  const result = await editFile<'present'>(fs, path, (text) => {
    if (text === removed.after) {
      outcome = 'restored'
      return { write: removed.before }
    }
    if (quizBlocks(splitFrontmatter(text).body).some((block) => block.activity.id === removed.id)) {
      return { stop: 'present' }
    }
    outcome = 'appended'
    const eol = lineBreakOf(text)
    const block = removed.block.replace(/\r?\n/gu, eol)
    return { write: appended(text, block.endsWith(eol) ? block : block + eol, eol) }
  })
  if (result === null) return 'missing-file'
  if ('stop' in result) return result.stop
  if (outcome === 'restored') await discardTrashItem(fs, removed.trashId)
  return outcome
}

// ---- pasted questions ---------------------------------------------------------------------------

/** A pasted block that cannot be a question: its line in the pasted text and the first reason. */
export interface PastedProblem {
  line: number
  /** What is wrong, for the screen's own words; `where` names the field ('' for the block). */
  code: ActivityProblem['code']
  where: string
  message: string
}

export interface PastedQuestions {
  questions: QuestionContent[]
  problems: PastedProblem[]
  /** Activity blocks of another kind (cards, exercises), left out. */
  ignored: number
  /** Valid questions beyond QUESTION_LIMITS.maxImport, left out. */
  leftOut: number
}

const encoder = new TextEncoder()

function lineAt(text: string, offset: number): number {
  let line = 0
  for (let index = 0; index < offset; index++) if (text.charCodeAt(index) === 0x0a) line++
  return line
}

/**
 * A pasted quiz's YAML read by the app's rules. Its id is not kept (the writer gives a new one), so
 * a block without one, or with one the app cannot use, is read with a stand-in in its place.
 */
function readPastedQuiz(yaml: string): QuizActivity | ActivityProblem {
  let read = parseActivity('quiz', yaml)
  if (read.activity === undefined && read.problems.every((problem) => problem.code === 'id')) {
    const document = parseDocument(yaml, { prettyErrors: false })
    if (document.errors.length === 0 && isMap(document.contents)) {
      document.set('id', 'q-colado')
      read = parseActivity('quiz', document.toString())
    }
  }
  if (read.activity?.kind === 'quiz') return read.activity
  return (
    read.problems.find((problem) => problem.code !== 'id') ??
    read.problems[0] ?? { code: 'shape', where: '', message: 'the block cannot be read' }
  )
}

/**
 * The questions of a pasted text: its top-level ```quiz blocks, read by the same rules as a topic's
 * (text stays text: nothing is ever read as HTML). Ids written in the paste are ignored (the
 * writer gives new ones). Everything outside the blocks is ignored. `empty`: nothing but spaces;
 * `too-large`: over QUESTION_LIMITS.maxPasteBytes.
 */
export function readPastedQuestions(
  text: string,
): PastedQuestions | { error: 'empty' | 'too-large' } {
  if (text.trim() === '') return { error: 'empty' }
  if (encoder.encode(text).length > QUESTION_LIMITS.maxPasteBytes) return { error: 'too-large' }
  const read: PastedQuestions = { questions: [], problems: [], ignored: 0, leftOut: 0 }
  for (const fence of scanBody(text).fences) {
    const kind = activityKindOf(fence.info)
    if (kind === null) continue
    if (kind !== 'quiz') {
      read.ignored += 1
      continue
    }
    const line = lineAt(text, fence.start)
    if (fence.depth > 0) {
      read.problems.push({
        line,
        code: 'nested',
        where: '',
        message: 'an activity must not be inside a quote or a list item',
      })
      continue
    }
    if (!fence.closed) {
      read.problems.push({
        line,
        code: 'unclosed',
        where: '',
        message: 'the block has no closing fence',
      })
      continue
    }
    const quiz = readPastedQuiz(text.slice(fence.contentStart, fence.contentEnd))
    if (!('kind' in quiz)) {
      read.problems.push({
        line,
        code: quiz.code,
        where: quiz.where,
        message: describeProblem(quiz),
      })
      continue
    }
    if (read.questions.length >= QUESTION_LIMITS.maxImport) {
      read.leftOut += 1
      continue
    }
    read.questions.push(contentOf(quiz))
  }
  return read
}
