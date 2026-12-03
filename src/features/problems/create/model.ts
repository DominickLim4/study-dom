import {
  DIFFICULTIES,
  entryFromTitle,
  folderName,
  isValidEntry,
  type Difficulty,
  type JsonValue,
  type NewProblem,
  type SolutionLang,
} from '@/vault'
import { checkArgs, checkExpected, checkName, type Checked } from '@/features/problems/case-input'
import { problemsStrings } from '@/features/problems/strings'

// What the problem guide holds while it is filled in, and how it becomes the vault's NewProblem.
// Pure: every message the guide shows comes from here, and so does what is written.

const text = problemsStrings

export interface CaseRow {
  /** Stable for the screen (keys, focus); not written. */
  key: string
  name: string
  /** The arguments as in a call, without the brackets: '[2, 7], 9'. */
  args: string
  expected: string
}

export interface ProblemDraft {
  step: number
  title: string
  difficulty: Difficulty | ''
  topics: string
  patterns: string
  source: string
  statement: string
  lang: SolutionLang
  /** Empty: the name from the title. */
  entry: string
  cases: CaseRow[]
  /** For new rows' keys. */
  nextKey: number
}

export function emptyProblemDraft(): ProblemDraft {
  return {
    step: 0,
    title: '',
    difficulty: '',
    topics: '',
    patterns: '',
    source: '',
    statement: '',
    lang: 'js',
    entry: '',
    cases: [{ key: 'case-1', name: '', args: '', expected: '' }],
    nextKey: 2,
  }
}

export function isDraftDirty(draft: ProblemDraft): boolean {
  return (
    draft.title.trim() !== '' ||
    draft.statement.trim() !== '' ||
    draft.topics.trim() !== '' ||
    draft.patterns.trim() !== '' ||
    draft.source.trim() !== '' ||
    draft.entry.trim() !== '' ||
    draft.cases.some((row) => !isBlankRow(row))
  )
}

export function labels(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function isWebLink(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function titleError(draft: ProblemDraft): string | null {
  return folderName(draft.title) === null ? text.create.nameMissing : null
}

export function sourceError(draft: ProblemDraft): string | null {
  const source = draft.source.trim()
  return source === '' || isWebLink(source) ? null : text.create.sourceInvalid
}

/** The function the cases call: the one typed, else one made from the title. */
export function entryOf(draft: ProblemDraft): string {
  return draft.entry.trim() === '' ? entryFromTitle(draft.title) : draft.entry.trim()
}

export function entryError(draft: ProblemDraft): string | null {
  return isValidEntry(entryOf(draft)) ? null : text.create.entryInvalid
}

export function isDifficulty(value: string): value is Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(value)
}

/** A row with nothing typed in it: left out, never an error. */
export function isBlankRow(row: CaseRow): boolean {
  return row.name.trim() === '' && row.args.trim() === '' && row.expected.trim() === ''
}

/** The arguments typed as in a call ('[2, 7], 9'): read as the list '[[2, 7], 9]'. */
export function checkCallArgs(textValue: string): Checked<JsonValue[]> {
  if (textValue.trim() === '') return { ok: true, value: [] }
  return checkArgs(`[${textValue}]`)
}

export interface RowCheck {
  name: Checked<string>
  args: Checked<JsonValue[]>
  expected: Checked<JsonValue>
  ok: boolean
}

export function checkRow(row: CaseRow): RowCheck {
  const name = checkName(row.name)
  const args = checkCallArgs(row.args)
  const expected = checkExpected(row.expected)
  return { name, args, expected, ok: name.ok && args.ok && expected.ok }
}

/** The rows that are not blank, each with its check. */
export function filledRows(draft: ProblemDraft): { row: CaseRow; check: RowCheck }[] {
  return draft.cases.filter((row) => !isBlankRow(row)).map((row) => ({ row, check: checkRow(row) }))
}

/** 'twoSum([2, 7, 11, 15], 9)' for a row, as JSON reads its arguments back. */
export function callText(entry: string, args: readonly JsonValue[]): string {
  return `${entry}(${args.map((value) => JSON.stringify(value)).join(', ')})`
}

/**
 * The vault's input for the draft, or null when a field still has to be fixed. What it returns
 * is exactly what the preview shows and what is written.
 */
export function newProblemOf(draft: ProblemDraft): NewProblem | null {
  if (titleError(draft) !== null || sourceError(draft) !== null || entryError(draft) !== null) {
    return null
  }
  const cases: NonNullable<NewProblem['cases']>[number][] = []
  for (const { check } of filledRows(draft)) {
    if (!check.name.ok || !check.args.ok || !check.expected.ok) return null
    cases.push({
      ...(check.name.value === '' ? {} : { name: check.name.value }),
      args: check.args.value,
      expected: check.expected.value,
    })
  }
  return {
    title: draft.title.trim(),
    topics: labels(draft.topics),
    patterns: labels(draft.patterns),
    entry: entryOf(draft),
    lang: draft.lang,
    cases,
    ...(draft.statement.trim() === '' ? {} : { statement: draft.statement }),
    ...(draft.difficulty === '' ? {} : { difficulty: draft.difficulty }),
    ...(draft.source.trim() === '' ? {} : { source: draft.source.trim() }),
  }
}
