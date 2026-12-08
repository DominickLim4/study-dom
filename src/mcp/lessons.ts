import type { VaultFS, VaultPath } from '@/platform/types'
import { extractActivities } from '@/vault/activities'
import { importPackage, type ImportResult, type PackageProblem } from '@/vault/packages'
import { writeZip } from '@/vault/zip'
import { ToolInputError } from './errors'
import { TOOL_LIMITS } from './inputs'

// Lesson text from a model, checked as the app reads it, and written the way the app writes
// content made elsewhere: as a content package through the app's importer, which checks every
// file again, gives every lesson and activity the id the app would, creates files only (never
// over another) and writes nothing at all when anything is wrong. The files travel to it as a zip
// built by the app's own writer: no separator line in a lesson can split it into other files.

const encoder = new TextEncoder()

/** Activity problems the importer repairs on its own, by writing an id. */
const REPAIRED = new Set(['id', 'duplicate-id'])

export function byteLength(text: string): number {
  return encoder.encode(text).length
}

/**
 * The body of a lesson as it will be written (LF line breaks, a final line break), after the
 * checks a model can act on: no frontmatter of its own, within the size limit, and every activity
 * block one the app reads (an invalid block would silently not count). `label` names the lesson in
 * messages. Throws ToolInputError.
 */
export function lessonBody(markdown: string, label: string): string {
  const text = markdown.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  if (text.trim() === '') {
    throw new ToolInputError(
      `A aula ${label} está vazia: mande o texto, ou deixe "markdown" de fora para ela ficar pendente.`,
    )
  }
  if (byteLength(text) > TOOL_LIMITS.maxLessonBytes) {
    throw new ToolInputError(
      `A aula ${label} passa de ${String(TOOL_LIMITS.maxLessonBytes)} bytes: divida-a em duas aulas.`,
    )
  }
  if (/^---[ \t]*\n/u.test(text)) {
    throw new ToolInputError(
      `A aula ${label} começa com um frontmatter (---): mande só o corpo em Markdown; o servidor escreve o frontmatter.`,
    )
  }
  const problems: string[] = []
  extractActivities(text).forEach((block, index) => {
    for (const problem of block.problems) {
      if (REPAIRED.has(problem.code)) continue
      const where = problem.where === '' ? '' : `, campo ${problem.where}`
      problems.push(
        `atividade ${String(index + 1)} (${block.kind}, linha ${String(block.line + 1)}${where}): ${problem.message}`,
      )
    }
  })
  if (problems.length > 0) {
    throw new ToolInputError(
      `A aula ${label} tem atividades que o app não lê, e elas não contariam: ${problems.slice(0, 10).join('; ')}. Corrija como format_guide descreve (blocos fora de listas e citações, fechados, com os campos certos) e mande de novo.`,
    )
  }
  return text.endsWith('\n') ? text : `${text}\n`
}

/** Writes `files` (paths under courses/<folder>/) through the app's package importer. */
export function importFiles(
  fs: VaultFS,
  files: readonly { path: VaultPath; text: string }[],
  now: Date,
): Promise<ImportResult> {
  const zip = writeZip(
    files.map((file) => ({
      path: file.path,
      bytes: encoder.encode(file.text),
      mtime: now.getTime(),
    })),
  )
  return importPackage(fs, { kind: 'zip', bytes: zip })
}

/** The importer's reasons, one per line, with the lesson each file is when known. */
export function describeProblems(
  problems: readonly PackageProblem[],
  labels: ReadonlyMap<string, string> = new Map(),
): string {
  return problems
    .slice(0, 10)
    .map((problem) => {
      const label = labels.get(problem.path) ?? problem.path
      const where = problem.where === undefined ? '' : ` (${problem.where})`
      return `${label === '' ? 'pacote' : label}${where}: ${problem.message}`
    })
    .join('; ')
}
