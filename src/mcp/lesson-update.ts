import { isVaultFsError } from '@/platform/types'
import { extractActivities, type ActivityBlock } from '@/vault/activities'
import { newActivityId } from '@/vault/activity-format'
import { lessonOwnership } from '@/vault/course-edit'
import { readLessonFrontmatter } from '@/vault/courses'
import {
  composedNoteText,
  joinFrontmatter,
  readNote,
  saveNoteBody,
  splitFrontmatter,
  type NoteFile,
} from '@/vault/notes'
import { PACKAGE_LIMITS } from '@/vault/package-format'
import { withActivityIds } from '@/vault/packages'
import { MAX_LESSON_TEXT, findLesson } from './courses'
import { ToolInputError, ToolStateError } from './errors'
import type { UpdateLessonInput } from './inputs'
import { byteLength, lessonBody } from './lessons'
import { findCourse } from './lookup'
import type { ToolOutput } from './output'
import { checkRevision, keepPrevious, previousVersionNote } from './revision'
import type { OpenedVault } from './vault'

// update_lesson: the body of a lesson already written is replaced by the model's text, under the
// second writer's rules. Only a course's own lesson (in its folder, `type: lesson`, naming this
// course) and only the version the model read (its revision). The frontmatter is kept byte for
// byte (the lesson's id, its course, its title), and so is the id of every activity block that
// stays: progress, spaced repetition and marks are keyed by them. An activity of the current text
// that is not in the new one must be named in dropActivities, an id the lesson does not have is
// refused, and a new block gets a new id, as the app's editor gives one. The text goes through the
// checks of create_course, the previous version goes to the trash, the write is conditional on the
// version read, and the file is read back.

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

const OWNERSHIP: Record<'outside' | 'not-a-lesson' | 'other-course', string> = {
  outside: 'é uma nota fora da pasta do curso (o sumário só a liga)',
  'not-a-lesson': 'não é um arquivo de aula (type: lesson)',
  'other-course': 'diz pertencer a outro curso',
}

interface PlannedIds {
  body: string
  kept: string[]
  added: string[]
  dropped: string[]
}

/**
 * The new body with every activity id settled: ids of the current text kept where the new text
 * keeps them, new ids for new blocks. Refuses (ToolInputError) an id the lesson does not have, an
 * id written twice, a current id neither kept nor dropped, and a drop of an id that is kept or was
 * never there.
 */
function settleIds(
  current: string,
  next: string,
  drop: readonly string[],
  now: Date,
  label: string,
): PlannedIds {
  const before = new Set(
    extractActivities(current).flatMap((block) => (block.id === undefined ? [] : [block.id])),
  )
  const blocks = extractActivities(next)
  const seen = new Set<string>()
  const unknown: string[] = []
  const twice: string[] = []
  for (const block of blocks) {
    if (block.id === undefined) continue
    if (seen.has(block.id)) twice.push(block.id)
    else if (!before.has(block.id)) unknown.push(block.id)
    seen.add(block.id)
  }
  if (twice.length > 0) {
    throw new ToolInputError(
      `A aula ${label} repete o id de atividade ${twice.join(', ')}: cada atividade tem o seu. Mantenha o id só no bloco que continua sendo aquela atividade e escreva os outros sem id. Nada foi gravado.`,
    )
  }
  if (unknown.length > 0) {
    throw new ToolInputError(
      `A aula ${label} tem atividades com ids que ela não tem hoje (${unknown.slice(0, 10).join(', ')}). Não invente ids nem copie de outra aula: escreva atividades novas sem a linha "id:", e o servidor dá um id novo a cada uma. Nada foi gravado.`,
    )
  }
  const wrongDrops = drop.filter((id) => seen.has(id) || !before.has(id))
  if (wrongDrops.length > 0) {
    throw new ToolInputError(
      `dropActivities lista ids que a aula ${label} não perde: ${wrongDrops.slice(0, 10).join(', ')} (ou continuam no texto novo, ou a aula não os tem). Liste só os ids de atividades do texto atual que saem. Nada foi gravado.`,
    )
  }
  const dropped = new Set(drop)
  const missing = [...before].filter((id) => !seen.has(id) && !dropped.has(id))
  if (missing.length > 0) {
    throw new ToolInputError(
      `O texto novo da aula ${label} não tem as atividades ${missing.slice(0, 20).join(', ')}, que ela tem hoje. Para manter uma atividade (e o progresso e a revisão espaçada dela), mantenha o bloco com a mesma linha "id:"; para tirá-la de propósito, ponha o id em dropActivities. Nada foi gravado.`,
    )
  }
  const ids = blocks.map((block) => block.id ?? newActivityId(block.kind, now))
  let body: string
  try {
    body = withActivityIds(next, blocks, ids)
  } catch {
    throw new ToolInputError(
      `Uma atividade nova da aula ${label} não pôde receber um id: escreva cada bloco novo no começo da linha, com um campo por linha (como format_guide mostra). Nada foi gravado.`,
    )
  }
  const written = extractActivities(body)
  if (
    written.length !== blocks.length ||
    written.some((block, index) => block.problems.length > 0 || block.id !== ids[index])
  ) {
    throw new ToolStateError(
      `Os ids das atividades novas da aula ${label} não puderam ser escritos sem mudar o resto do bloco. Nada foi gravado.`,
    )
  }
  const added = blocks.flatMap((block: ActivityBlock, index) =>
    block.id === undefined ? [ids[index] ?? ''] : [],
  )
  return { body, kept: [...seen], added, dropped: [...dropped] }
}

async function readLesson(vault: OpenedVault, path: string): Promise<NoteFile> {
  try {
    return await readNote(vault.fs, path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) {
      throw new ToolStateError(
        `O arquivo da aula (${path}) sumiu desde que o índice o leu. Nada foi gravado. Chame get_course de novo.`,
      )
    }
    throw error
  }
}

export async function updateLesson(
  vault: OpenedVault,
  input: UpdateLessonInput,
  now: Date = new Date(),
): Promise<ToolOutput> {
  const course = await findCourse(vault.index(), input.course)
  const lesson = findLesson(course, input.lesson)
  if (lesson.path === null) {
    throw new ToolInputError(
      `A aula "${lesson.title}" (${lesson.target}) ainda está pendente: não tem texto para editar. Escreva-a com write_lesson.`,
    )
  }
  const label = `"${oneLine(lesson.title)}"`
  const note = await readLesson(vault, lesson.path)
  const current = joinFrontmatter(note.frontmatterRaw, note.body)
  const courseText = (await vault.fs.readText(course.path)).text
  const kept = lessonOwnership({ path: course.path, text: courseText }, note.path, current)
  if (kept !== null) {
    throw new ToolInputError(
      `A aula ${label} (${note.path}) ${OWNERSHIP[kept.reason]}; o servidor só edita as aulas do próprio curso. Edite-a no app.`,
    )
  }
  await checkRevision(
    input.revision,
    current,
    `A aula ${label}`,
    'get_course (com course e lesson)',
  )
  if (note.body.length > MAX_LESSON_TEXT) {
    throw new ToolInputError(
      `A aula ${label} é longa demais para ser editada pelo servidor (o texto inteiro não cabe numa leitura). Edite-a no app.`,
    )
  }

  const body = lessonBody(input.markdown, label)
  const planned = settleIds(note.body, body, input.dropActivities ?? [], now, label)
  const text = composedNoteText(note, planned.body)
  if (text === current) {
    return { text: `Nada mudou: o texto mandado é o que a aula ${label} já tem.`, path: note.path }
  }
  if (byteLength(text) > PACKAGE_LIMITS.maxTextBytes) {
    throw new ToolInputError(
      `A aula ${label} passaria de ${String(PACKAGE_LIMITS.maxTextBytes)} bytes: divida-a em duas aulas.`,
    )
  }

  const item = await keepPrevious(vault, note.path, current, now)
  const saved = await saveNoteBody(vault.fs, note, planned.body)
  if (saved.status !== 'saved') {
    throw new ToolStateError(
      `A aula ${label} mudou ${saved.status === 'missing' ? 'de lugar ou sumiu' : '(talvez no app)'} entre a leitura e a gravação: nada foi gravado nela. Uma cópia da versão que você leu ficou na lixeira do cofre. Chame get_course com a aula de novo e refaça a edição sobre o texto atual.`,
    )
  }

  // Read back: what is on disk must be exactly what was meant, read as the app reads it.
  const back = (await vault.fs.readText(note.path)).text
  const split = splitFrontmatter(back)
  const facts = readLessonFrontmatter(split.frontmatterRaw)
  const before = readLessonFrontmatter(note.frontmatterRaw)
  const blocks = extractActivities(split.body)
  const expected = extractActivities(planned.body).map((block) => block.id)
  if (
    back !== text ||
    split.frontmatterRaw !== note.frontmatterRaw ||
    facts.id !== before.id ||
    facts.course !== course.id ||
    blocks.some((block) => block.problems.length > 0) ||
    blocks.map((block) => block.id).join('\n') !== expected.join('\n')
  ) {
    throw new ToolStateError(
      `A aula ${label} foi gravada em ${note.path}, mas ao relê-la o app não lê o que foi pedido. A versão anterior está na lixeira do cofre. Abra a aula no app para conferir.`,
    )
  }

  const lines = [`Aula ${label} atualizada em ${note.path}.`]
  const activityFacts = [
    `${String(planned.kept.length)} mantidas`,
    ...(planned.added.length === 0 ? [] : [`${String(planned.added.length)} novas`]),
    ...(planned.dropped.length === 0 ? [] : [`${String(planned.dropped.length)} retiradas`]),
  ]
  lines.push(`Atividades: ${activityFacts.join(', ')}.`)
  lines.push(previousVersionNote([item]))
  lines.push(
    'Marcas de marca-texto cujo trecho mudou continuam guardadas; as que não acharem mais o trecho aparecem em "Sem lugar" na aula.',
  )
  return { text: lines.join('\n'), path: note.path }
}
