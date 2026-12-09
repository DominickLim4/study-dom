import { isVaultFsError, type VaultPath } from '@/platform/types'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { extractActivities } from '@/vault/activities'
import { CourseInputError, planCourse } from '@/vault/course-create'
import { addPendingCourseLesson } from '@/vault/course-edit'
import { COURSES_DIR, LESSON_TYPE } from '@/vault/course-format'
import type { CourseEditRefusal } from '@/vault/course-outline-edit'
import { readCourse, readLessonFrontmatter } from '@/vault/courses'
import { joinFrontmatter, splitFrontmatter } from '@/vault/notes'
import type { ImportResult } from '@/vault/packages'
import { joinPath, pathKey } from '@/vault/paths'
import { ToolInputError, ToolStateError } from './errors'
import { TOOL_LIMITS, type CreateCourseInput } from './inputs'
import { byteLength, describeProblems, importFiles, lessonBody } from './lessons'
import { findCourse, titleKey } from './lookup'
import type { ToolOutput } from './output'
import { revisionOf } from './revision'
import type { OpenedVault } from './vault'

// Courses through the MCP server. A new course is planned by the app's own planCourse (ids, file
// names, outline, frontmatter), its written lessons get the model's text, and the whole course is
// written by the app's package importer (ids for activities, nothing over anything, all or
// nothing when the content is wrong). Lessons without text stay pending in the outline, as the
// app shows them. A lesson added later goes first into the outline (the one edit of an existing
// file the server makes, by the app's course-edit operation, over the version read), then its
// file; if the file cannot be written the lesson is simply pending, and write_lesson can write it.

/** The longest lesson body get_course shows whole, and so the longest update_lesson edits. */
export const MAX_LESSON_TEXT = 200_000

function today(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/** The ImportResult of one group, or the reason to stop, as a tool error. */
function imported(result: ImportResult, labels: Map<string, string>) {
  if (result.status === 'invalid') {
    throw new ToolInputError(
      `O app recusou o conteúdo, e nada foi gravado: ${describeProblems(result.problems, labels)}.`,
    )
  }
  const [group] = result.groups
  if (result.failed !== undefined) {
    const written = group?.files.filter((file) => file.outcome === 'created').map((file) => file.to)
    throw new ToolStateError(
      `A gravação parou em ${result.failed.path}: ${result.failed.message}. ${written === undefined || written.length === 0 ? 'Nada foi gravado.' : `Já gravado: ${written.join(', ')}.`} Nada foi sobrescrito; confira no app antes de tentar de novo.`,
    )
  }
  if (group === undefined) throw new ToolStateError('O app não gravou nada.')
  return group
}

export async function createCourse(
  vault: OpenedVault,
  input: CreateCourseInput,
  now: Date = new Date(),
): Promise<ToolOutput> {
  let planned
  try {
    planned = planCourse(
      {
        title: input.title,
        ...(input.level === undefined ? {} : { level: input.level }),
        ...(input.category === undefined ? {} : { category: input.category }),
        ...(input.language === undefined ? {} : { language: input.language }),
        ...(input.description === undefined ? {} : { description: input.description }),
        origin: { by: 'generated', at: today(now) },
        modules: input.modules.map((module) => ({
          title: module.title,
          lessons: module.lessons.map((lesson) => ({ title: lesson.title })),
        })),
      },
      now,
    )
  } catch (error) {
    if (!(error instanceof CourseInputError)) throw error
    throw new ToolInputError(`O curso não pode ser criado assim: ${error.message}.`)
  }

  const lessons = input.modules.flatMap((module, m) =>
    module.lessons.map((lesson, l) => ({
      ...lesson,
      label: `"${oneLine(lesson.title)}" (módulo ${String(m + 1)}, aula ${String(l + 1)})`,
    })),
  )
  const [courseFile, ...lessonFiles] = planned.plan.files
  if (courseFile === undefined) throw new ToolStateError('O plano do curso veio vazio.')
  const folder = `${COURSES_DIR}/${planned.plan.stem}`
  const files = [{ path: `${folder}/${courseFile.name}`, text: courseFile.text }]
  const labels = new Map<string, string>([[files[0]?.path ?? '', 'course.md']])
  const pending: string[] = []
  for (const [index, lesson] of lessons.entries()) {
    const file = lessonFiles[index]
    if (file === undefined) throw new ToolStateError('O plano do curso não tem todas as aulas.')
    if (lesson.markdown === undefined) {
      pending.push(file.name.replace(/\.md$/u, ''))
      continue
    }
    const body = lessonBody(lesson.markdown, lesson.label)
    const path = `${folder}/${file.name}`
    files.push({ path, text: joinFrontmatter(splitFrontmatter(file.text).frontmatterRaw, body) })
    labels.set(path, `aula ${lesson.label}`)
  }
  const total = files.reduce((sum, file) => sum + byteLength(file.text), 0)
  if (total > TOOL_LIMITS.maxCourseBytes) {
    throw new ToolInputError(
      `O curso passa de ${String(TOOL_LIMITS.maxCourseBytes)} bytes: crie-o com menos texto e escreva as outras aulas depois com write_lesson.`,
    )
  }

  const group = imported(await importFiles(vault.fs, files, now), labels)
  const dir = group.to
  const course = await readCourse(vault.fs, dir)
  const writtenTargets = course.lessons.filter((lesson) => lesson.path !== null).length
  const ok =
    course.issues.length === 0 &&
    course.lessons.length === lessons.length &&
    course.pending.map((entry) => entry.target).join('\n') === pending.join('\n') &&
    writtenTargets === lessons.length - pending.length &&
    course.lessons.every(
      (lesson) =>
        lesson.lesson === undefined ||
        (lesson.lesson.course === course.id && lesson.lesson.issues.length === 0),
    )
  if (!ok) {
    throw new ToolStateError(
      `O curso foi gravado em ${dir}, mas ao relê-lo o app não lê o que foi pedido. Abra-o no app para conferir; o servidor não apaga o que gravou.`,
    )
  }
  const lines = [
    `Curso criado em ${dir}.`,
    `${String(course.modules.length)} módulos, ${String(lessons.length)} aulas: ${String(lessons.length - pending.length)} escritas, ${String(pending.length)} pendentes.`,
  ]
  if (group.outcome === 'beside') {
    lines.push('Já havia uma pasta com esse nome; este curso foi salvo com o próximo número livre.')
  }
  if (pending.length > 0) {
    lines.push(`Pendentes (escreva com write_lesson): ${pending.join(', ')}.`)
  }
  lines.push('Ele aparece em Cursos no app study-dom, marcado como conteúdo gerado.')
  return { text: lines.join('\n'), path: dir }
}

export async function listCourses(vault: OpenedVault): Promise<ToolOutput> {
  const courses = await vault.index().courses()
  if (courses.length === 0) return { text: 'Nenhum curso no cofre ainda.' }
  const lines = [`${String(courses.length)} curso(s):`]
  for (const course of courses) {
    const pending = course.lessons.filter((lesson) => lesson.path === null).length
    const facts = [
      course.category === undefined ? 'sem categoria' : `categoria: ${course.category.join('/')}`,
      ...(course.level === undefined ? [] : [`nível: ${course.level}`]),
      `${String(course.modules.length)} módulos`,
      `${String(course.lessons.length)} aulas`,
      `${String(pending)} pendente${pending === 1 ? '' : 's'}`,
    ]
    lines.push(`- ${course.title} — ${course.dir} (${facts.join(', ')})`)
  }
  return { text: lines.join('\n') }
}

/** The lesson of `course` the model names, by its outline name or its exact title. */
export function findLesson(course: IndexedCourse, query: string): IndexedLesson {
  const exact =
    course.lessons.find((lesson) => lesson.target === query) ??
    course.lessons.find((lesson) => pathKey(lesson.target) === pathKey(query))
  if (exact !== undefined) return exact
  const matches = course.lessons.filter((lesson) => titleKey(lesson.title) === titleKey(query))
  const [first] = matches
  if (first !== undefined && matches.length === 1) return first
  const listed = course.lessons
    .slice(0, 40)
    .map((lesson) => `${lesson.target} ("${lesson.title}")`)
    .join(', ')
  throw new ToolInputError(
    matches.length > 1
      ? `Há mais de uma aula com o título "${query}" em "${course.title}": use o nome no sumário (${matches.map((lesson) => lesson.target).join(', ')}).`
      : `O curso "${course.title}" não tem a aula "${query}". Aulas: ${listed}.`,
  )
}

function outlineText(course: IndexedCourse): string[] {
  const lines: string[] = []
  let module = -2
  for (const lesson of course.lessons) {
    if (lesson.module !== module) {
      module = lesson.module
      lines.push(
        '',
        module === -1 ? '(antes do primeiro módulo)' : `## ${course.modules[module] ?? ''}`,
      )
    }
    const state =
      lesson.path === null
        ? 'pendente'
        : `escrita, ${String(lesson.activities.length)} atividades${lesson.brokenActivities > 0 ? `, ${String(lesson.brokenActivities)} quebradas` : ''}`
    lines.push(`- ${lesson.target} — ${lesson.title} (${state})`)
  }
  // Modules with no lesson yet still exist.
  for (const [index, name] of course.modules.entries()) {
    if (!course.lessons.some((lesson) => lesson.module === index))
      lines.push('', `## ${name}`, '(sem aulas)')
  }
  return lines
}

export async function getCourse(
  vault: OpenedVault,
  input: { course: string; lesson?: string | undefined },
): Promise<ToolOutput> {
  const course = await findCourse(vault.index(), input.course)
  if (input.lesson === undefined) {
    const read = await vault.fs.readText(course.path)
    // The outline shown comes from the index: its revision must be of the very text it read.
    if (read.stat.size !== course.size || read.stat.mtime !== course.mtime) {
      throw new ToolStateError(
        `O course.md de "${course.title}" mudou enquanto era lido (talvez no app). Chame get_course de novo.`,
      )
    }
    const lines = [
      `# ${course.title}`,
      `Pasta: ${course.dir}`,
      `Revisão: ${await revisionOf(read.text)} (para update_course)`,
    ]
    const facts = [
      ...(course.level === undefined ? [] : [`nível: ${course.level}`]),
      ...(course.category === undefined ? [] : [`categoria: ${course.category.join('/')}`]),
      ...(course.language === undefined ? [] : [`idioma: ${course.language}`]),
      ...(course.origin === undefined ? [] : ['conteúdo gerado']),
    ]
    if (facts.length > 0) lines.push(facts.join(' · '))
    if (course.description !== undefined) lines.push('', course.description)
    lines.push(...outlineText(course))
    return { text: lines.join('\n'), path: course.dir }
  }
  const lesson = findLesson(course, input.lesson)
  if (lesson.path === null) {
    throw new ToolInputError(
      `A aula "${lesson.title}" (${lesson.target}) ainda está pendente: não tem texto. Escreva-a com write_lesson.`,
    )
  }
  const whole = (await vault.fs.readText(lesson.path)).text
  const { body } = splitFrontmatter(whole)
  const cut = body.length > MAX_LESSON_TEXT
  const text = [
    `# ${lesson.title}`,
    `Arquivo: ${lesson.path}`,
    cut
      ? 'Revisão: nenhuma (a aula é longa demais para ser editada pelo servidor; edite no app)'
      : `Revisão: ${await revisionOf(whole)} (para update_lesson)`,
    '',
    cut ? body.slice(0, MAX_LESSON_TEXT) : body,
    ...(cut ? ['', `(texto cortado em ${String(MAX_LESSON_TEXT)} caracteres)`] : []),
  ].join('\n')
  return { text, path: lesson.path }
}

/** Writes the file of the pending lesson `target` of `course`, as a new file. */
async function writeLessonFile(
  vault: OpenedVault,
  course: { dir: VaultPath; id: string },
  target: string,
  title: string,
  body: string,
): Promise<VaultPath> {
  let path: VaultPath
  try {
    path = joinPath(course.dir, `${target}.md`)
  } catch {
    throw new ToolStateError(
      `O nome "${target}" no sumário não serve como nome de arquivo; corrija o sumário no app.`,
    )
  }
  const text = `---\ntype: ${LESSON_TYPE}\ncourse: ${JSON.stringify(course.id)}\ntitle: ${JSON.stringify(oneLine(title))}\n---\n${body}`
  const group = imported(
    await importFiles(vault.fs, [{ path, text }], new Date()),
    new Map([[path, `aula "${title}"`]]),
  )
  const [file] = group.files
  if (file === undefined || file.outcome === 'beside') {
    throw new ToolStateError(
      `Um arquivo apareceu com o nome da aula enquanto ela era gravada e foi mantido como estava${file === undefined ? '' : `; o texto foi salvo em ${file.to}, fora do sumário`}. Confira no app.`,
    )
  }
  const written = splitFrontmatter((await vault.fs.readText(file.to)).text)
  const facts = readLessonFrontmatter(written.frontmatterRaw)
  const broken = extractActivities(written.body).some((block) => block.problems.length > 0)
  if (
    file.outcome === 'created' &&
    (facts.course !== course.id || facts.issues.length > 0 || broken)
  ) {
    throw new ToolStateError(
      `A aula foi gravada em ${file.to}, mas ao relê-la o app não lê o que foi pedido. Abra-a no app para conferir.`,
    )
  }
  return file.to
}

function noCourseId(title: string): ToolStateError {
  return new ToolStateError(
    `O curso "${title}" não tem id no course.md, e uma aula precisa dele. Abra o curso no app para corrigir.`,
  )
}

function courseId(course: IndexedCourse): string {
  if (course.id === undefined) throw noCourseId(course.title)
  return course.id
}

export async function writeLesson(
  vault: OpenedVault,
  input: { course: string; lesson: string; markdown: string },
): Promise<ToolOutput> {
  const course = await findCourse(vault.index(), input.course)
  const lesson = findLesson(course, input.lesson)
  if (lesson.path !== null) {
    throw new ToolInputError(
      `A aula "${lesson.title}" já tem texto (${lesson.path}); write_lesson só escreve aulas pendentes. Para mudar o texto dela, leia-a com get_course (course e lesson) e use update_lesson com a revisão; para uma aula nova, use add_lesson.`,
    )
  }
  const id = courseId(course)
  const body = lessonBody(input.markdown, `"${lesson.title}"`)
  const path = await writeLessonFile(
    vault,
    { dir: course.dir, id },
    lesson.target,
    lesson.title,
    body,
  )
  return {
    text: `Aula "${lesson.title}" escrita em ${path}. O sumário de "${course.title}" já a liga.`,
    path,
  }
}

const REFUSALS: Partial<Record<CourseEditRefusal, string>> = {
  invalid: 'o título da aula não pode virar um item do sumário; use outro título',
  'not-found': 'o módulo não está mais lá; chame get_course e tente de novo',
  limit: 'o curso chegou ao limite de aulas',
  unsafe:
    'o sumário deste curso foi escrito de um jeito que o app não edita com segurança; adicione a aula no app',
  frontmatter: 'o frontmatter do course.md não pôde ser lido; abra o curso no app',
}

export async function addLesson(
  vault: OpenedVault,
  input: {
    course: string
    title: string
    module?: string | undefined
    position?: number | undefined
    markdown?: string | undefined
  },
): Promise<ToolOutput> {
  const course = await findCourse(vault.index(), input.course)
  const id = courseId(course)
  let module = course.modules.length - 1
  if (input.module !== undefined) {
    const wanted = titleKey(input.module)
    module = course.modules.findIndex((name) => titleKey(name) === wanted)
    if (module === -1) {
      throw new ToolInputError(
        `O curso "${course.title}" não tem o módulo "${input.module}". Módulos: ${course.modules.map((name) => `"${name}"`).join(', ') || '(nenhum)'}.`,
      )
    }
  }
  const inModule = course.lessons.filter((lesson) => lesson.module === module).length
  const position = input.position === undefined ? inModule : input.position - 1
  if (position > inModule) {
    throw new ToolInputError(
      `A posição ${String(input.position ?? 0)} passa do fim do módulo, que tem ${String(inModule)} aulas: use de 1 a ${String(inModule + 1)}, ou deixe de fora para pôr no fim.`,
    )
  }
  const title = oneLine(input.title)
  // Checked before course.md is touched: nothing is written for a lesson that would be refused.
  const body = input.markdown === undefined ? null : lessonBody(input.markdown, `"${title}"`)

  const added = await addPendingCourseLesson(
    vault.fs,
    course.dir,
    { title, module, position },
    { expected: { size: course.size, mtime: course.mtime } },
  ).catch((error: unknown) => {
    if (isVaultFsError(error, 'invalid-path')) {
      throw new ToolInputError('O título da aula não serve como nome de arquivo; use outro título.')
    }
    throw error
  })
  switch (added.kind) {
    case 'saved':
      break
    case 'conflict':
    case 'missing':
      throw new ToolStateError(
        `O course.md de "${course.title}" mudou ou sumiu desde que foi lido (talvez pelo app). Nada foi gravado. Chame get_course e tente de novo.`,
      )
    case 'refused':
      if (added.reason === 'course-id') throw noCourseId(course.title)
      throw new ToolInputError(
        `O sumário recusou a aula: ${REFUSALS[added.reason] ?? added.reason}. Nada foi gravado.`,
      )
  }
  const where =
    module === -1 ? 'no início do sumário' : `no módulo "${course.modules[module] ?? ''}"`
  if (body === null) {
    return {
      text: `Aula "${title}" adicionada ${where}, como pendente (${added.target}). Escreva o texto com write_lesson.`,
    }
  }
  let path: VaultPath
  try {
    path = await writeLessonFile(vault, { dir: course.dir, id }, added.target, title, body)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new ToolStateError(
      `A aula "${title}" entrou no sumário (${added.target}), mas o arquivo não foi gravado: ${reason} Ela fica pendente; escreva-a com write_lesson.`,
    )
  }
  return {
    text: `Aula "${title}" adicionada ${where} e escrita em ${path}.`,
    path,
  }
}
