import { isVaultFsError, type Stat, type VaultPath } from '@/platform/types'
import { parseCourseCategory } from '@/vault/course-category'
import { courseLessonFile, lessonOwnership } from '@/vault/course-edit'
import { lessonTarget, readOutline } from '@/vault/course-format'
import {
  editOutline,
  lessonAlias,
  outlineShape,
  withCourseInfo,
  type CourseEditRefusal,
  type CourseInfoChange,
  type OutlineEdit,
} from '@/vault/course-outline-edit'
import { readCourse } from '@/vault/courses'
import { setFrontmatterText } from '@/vault/frontmatter-edit'
import type { IndexedCourse } from '@/vault'
import { splitFrontmatter } from '@/vault/notes'
import { isValidName, joinPath, pathKey } from '@/vault/paths'
import { moveToTrash, type TrashItem } from '@/vault/trash'
import { findLesson } from './courses'
import { ToolInputError, ToolStateError } from './errors'
import type { UpdateCourseInput } from './inputs'
import { findCourse, titleKey } from './lookup'
import type { ToolOutput } from './output'
import { checkRevision, keepPrevious, previousVersionNote } from './revision'
import type { OpenedVault } from './vault'

// update_course: a course's details and outline change under the second writer's rules, through
// the app's own text edits of course.md (editOutline, withCourseInfo: only the lines an edit names
// change, and each edit is read back). The whole change is planned in memory first, so a call
// that would be refused writes nothing; then it lands in this order:
// 1. the previous course.md goes to the trash, and course.md is written once, over the version
//    the model read (its revision) and the index described;
// 2. each retitled lesson's `title` line, over the version read just before (previous version in
//    the trash first);
// 3. each lesson taken out goes to the trash, as the app's removeCourseLesson does it.
// The outline is written before any lesson file moves, so no outline item ever points at a file
// that is gone. A step after 1 that fails leaves the rest done and the answer says what is left;
// a lesson file left outside the outline can be taken out by naming it in removeLessons again.

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

const REFUSALS: Record<CourseEditRefusal, string> = {
  'not-found': 'uma aula ou um módulo não está mais no sumário como foi lido',
  invalid: 'um título não pode ser escrito no sumário (vazio ou longo demais)',
  limit: 'o curso passaria do limite de módulos ou de aulas',
  repeated:
    'o sumário liga a mesma aula mais de uma vez; corrija isso no app antes de mexer na estrutura',
  unsafe:
    'o sumário deste curso foi escrito de um jeito que o app não edita com segurança nesse ponto; faça essa mudança no app',
  frontmatter: 'o frontmatter do course.md não pode ser editado linha a linha; mude no app',
  presentation:
    'a apresentação do curso tem mais de um parágrafo simples; mude a apresentação no app',
  'course-id': 'o curso não tem id',
  unsaved: 'há texto não salvo',
}

function refused(reason: CourseEditRefusal, step: string): ToolInputError {
  return new ToolInputError(
    `A mudança não pode ser feita (${step}): ${REFUSALS[reason]}. Nada foi gravado.`,
  )
}

/** One step of the plan, on course.md's text. */
function apply(text: string, edit: OutlineEdit, step: string): string {
  const result = editOutline(text, edit)
  if (!result.ok) throw refused(result.reason, step)
  return result.text
}

interface Removal {
  target: string
  /** Still in the outline (taken out by the plan), or a lesson file already outside it. */
  linked: boolean
}

interface Retitle {
  target: string
  title: string
  /** Whether the title in the outline changes. */
  changed: boolean
}

interface Plan {
  text: string
  removals: Removal[]
  retitles: Retitle[]
  removedModules: string[]
  /** The category asked, as names (null: none); undefined when it does not change. */
  category?: readonly string[] | null
}

/** The current module the model names by its title in `from`. */
function moduleIndex(modules: readonly string[], from: string): number {
  const matches = modules.flatMap((name, index) =>
    titleKey(name) === titleKey(from) ? [index] : [],
  )
  const [only] = matches
  if (only !== undefined && matches.length === 1) return only
  throw new ToolInputError(
    matches.length > 1
      ? `Há mais de um módulo com o título "${from}"; dê nomes diferentes a eles no app antes. Nada foi gravado.`
      : `O curso não tem o módulo "${from}". Módulos: ${modules.map((name) => `"${name}"`).join(', ') || '(nenhum)'}. Nada foi gravado.`,
  )
}

/**
 * A lesson file of the course folder that the outline no longer links (left by a removal that
 * stopped half-way), named by its file name; null when `query` names none.
 */
async function looseLesson(
  vault: OpenedVault,
  course: IndexedCourse,
  query: string,
): Promise<string | null> {
  const name = query.trim().replace(/\.md$/iu, '')
  if (name === '' || name.includes('/') || name.startsWith('.') || !isValidName(`${name}.md`)) {
    return null
  }
  const path = joinPath(course.dir, `${name}.md`)
  if ((await vault.fs.stat(path)) === null) return null
  // Linked by the outline under any spelling of its target (a name, or a path): not loose.
  if (
    course.lessons.some(
      (lesson) =>
        pathKey(lesson.target) === pathKey(name) ||
        (lesson.path !== null && pathKey(lesson.path) === pathKey(path)),
    )
  ) {
    return null
  }
  return lessonTarget(path)
}

async function plan(
  vault: OpenedVault,
  course: IndexedCourse,
  text: string,
  input: UpdateCourseInput,
): Promise<Plan> {
  const read = readOutline(splitFrontmatter(text).body)
  const structural = input.modules !== undefined || input.removeLessons !== undefined
  if (structural && read.repeated.length > 0) throw refused('repeated', 'sumário')

  // Lessons taken out: of the outline, or a lesson file already outside it.
  const removals: Removal[] = []
  for (const query of input.removeLessons ?? []) {
    let removal: Removal
    try {
      removal = { target: findLesson(course, query).target, linked: true }
    } catch (error) {
      const loose = await looseLesson(vault, course, query)
      if (loose === null) throw error
      removal = { target: loose, linked: false }
    }
    if (removals.some((other) => pathKey(other.target) === pathKey(removal.target))) {
      throw new ToolInputError(`removeLessons repete a aula "${query}". Nada foi gravado.`)
    }
    removals.push(removal)
  }

  let next = text
  const retitles: Retitle[] = []
  const removedModules: string[] = []
  for (const removal of removals) {
    if (removal.linked) {
      next = apply(next, { op: 'remove-lesson', target: removal.target }, `tirar ${removal.target}`)
    }
  }

  if (input.modules !== undefined) {
    const entries = input.modules
    const loose = entries[0]?.title === undefined ? entries[0] : undefined
    const wanted = loose === undefined ? entries : entries.slice(1)
    for (const entry of wanted) {
      if (entry.title === undefined) {
        throw new ToolInputError(
          'Só a primeira entrada de modules pode ficar sem title (as aulas antes do primeiro módulo). Nada foi gravado.',
        )
      }
    }
    if (loose?.from !== undefined) {
      throw new ToolInputError(
        'A entrada sem title (aulas antes do primeiro módulo) não leva from.',
      )
    }

    // Every lesson of the outline exactly once, or taken out.
    const placed = new Map<string, string>()
    const removedTargets = new Set(removals.map((removal) => pathKey(removal.target)))
    for (const entry of entries) {
      for (const item of entry.lessons) {
        const lesson = findLesson(course, item.lesson)
        const key = pathKey(lesson.target)
        if (placed.has(key)) {
          throw new ToolInputError(
            `A aula "${lesson.title}" (${lesson.target}) aparece duas vezes em modules: cada aula fica num lugar só. Nada foi gravado.`,
          )
        }
        if (removedTargets.has(key)) {
          throw new ToolInputError(
            `A aula "${lesson.title}" (${lesson.target}) está em modules e em removeLessons. Nada foi gravado.`,
          )
        }
        placed.set(key, lesson.target)
        // Every title given is applied (a no-op where it already is), so a call repeated after a
        // title line that could not be written finishes it.
        if (item.title !== undefined) {
          retitles.push({
            target: lesson.target,
            title: oneLine(item.title),
            changed: lessonAlias(item.title) !== lesson.title,
          })
        }
      }
    }
    const missing = course.lessons.filter(
      (lesson) =>
        !placed.has(pathKey(lesson.target)) && !removedTargets.has(pathKey(lesson.target)),
    )
    if (missing.length > 0) {
      throw new ToolInputError(
        `modules não tem as aulas ${missing
          .slice(0, 20)
          .map((lesson) => `"${lesson.title}" (${lesson.target})`)
          .join(
            ', ',
          )}. Ponha cada aula do curso em algum módulo, ou em removeLessons para tirá-la de propósito. Nada foi gravado.`,
      )
    }

    // Modules: which current module each entry continues, by its title in `from`.
    const current = [...course.modules]
    const continued = new Map<number, number>()
    for (const [index, entry] of wanted.entries()) {
      if (entry.from === undefined) continue
      const from = moduleIndex(current, entry.from)
      if ([...continued.values()].includes(from)) {
        throw new ToolInputError(
          `Dois módulos dizem vir de "${entry.from}": cada módulo atual continua em um só. Nada foi gravado.`,
        )
      }
      continued.set(index, from)
    }
    // ids[i]: what module i of the text is now: a current module (its index) or a new one ('n<j>').
    let ids: (number | string)[] = current.map((_, index) => index)
    const nameAt = (index: number) => outlineShape(next).modules[index] ?? ''
    const kept = new Set(continued.values())
    for (let index = current.length - 1; index >= 0; index--) {
      if (kept.has(index)) continue
      const at = ids.indexOf(index)
      removedModules.push(current[index] ?? '')
      next = apply(
        next,
        { op: 'remove-module', index: at, module: nameAt(at) },
        `tirar o módulo "${current[index] ?? ''}"`,
      )
      ids = ids.filter((id) => id !== index)
    }
    for (const [index, entry] of wanted.entries()) {
      const from = continued.get(index)
      const title = entry.title ?? ''
      if (from === undefined) {
        const position = ids.length
        next = apply(next, { op: 'add-module', name: title, position }, `criar o módulo "${title}"`)
        ids.push(`n${String(index)}`)
      } else {
        const at = ids.indexOf(from)
        next = apply(
          next,
          { op: 'rename-module', index: at, module: nameAt(at), name: title },
          `renomear o módulo "${current[from] ?? ''}"`,
        )
      }
    }
    for (const [index] of wanted.entries()) {
      const id = continued.get(index) ?? `n${String(index)}`
      const at = ids.indexOf(id)
      if (at === index) continue
      next = apply(
        next,
        { op: 'move-module', from: at, module: nameAt(at), to: index },
        `pôr o módulo "${wanted[index]?.title ?? ''}" na posição ${String(index + 1)}`,
      )
      ids.splice(at, 1)
      ids.splice(index, 0, id)
    }
    for (const [m, entry] of entries.entries()) {
      const module = loose === undefined ? m : m - 1
      for (const [position, item] of entry.lessons.entries()) {
        const target = placed.get(pathKey(findLesson(course, item.lesson).target)) ?? ''
        next = apply(
          next,
          { op: 'move-lesson', target, module, position },
          `pôr ${target} no lugar`,
        )
      }
    }
    for (const retitle of retitles) {
      next = apply(
        next,
        { op: 'retitle-lesson', target: retitle.target, title: retitle.title },
        `renomear ${retitle.target}`,
      )
    }

    // The whole outline, read back, must be exactly the one asked.
    const shape = outlineShape(next)
    const asked = entries.flatMap((entry, m) =>
      entry.lessons.map((item) => {
        const lesson = findLesson(course, item.lesson)
        return {
          target: lesson.target,
          title: item.title === undefined ? undefined : lessonAlias(item.title),
          module: loose === undefined ? m : m - 1,
        }
      }),
    )
    const same =
      shape.modules.length === wanted.length &&
      shape.modules.every((name, index) => name === oneLine(wanted[index]?.title ?? '')) &&
      shape.lessons.length === asked.length &&
      shape.lessons.every(
        (lesson, index) =>
          lesson.target === asked[index]?.target &&
          lesson.module === asked[index].module &&
          (asked[index].title === undefined || lesson.title === asked[index].title),
      )
    if (!same) throw refused('unsafe', 'sumário final')
  }

  const change: CourseInfoChange = {}
  if (input.title !== undefined) change.title = input.title
  if (input.level !== undefined) change.level = input.level
  if (input.description !== undefined)
    change.description = input.description === '' ? null : input.description
  if (input.category !== undefined) {
    if (input.category === null) change.category = null
    else {
      const names = parseCourseCategory(input.category)
      if (names === null) {
        throw new ToolInputError(
          `A categoria "${input.category}" não serve: de 1 a 4 nomes separados por "/", cada um com até 60 caracteres. Nada foi gravado.`,
        )
      }
      change.category = names
    }
  }
  const info = withCourseInfo(next, change)
  if (!info.ok) throw refused(info.reason, 'dados do curso')
  return {
    text: info.text,
    removals,
    retitles,
    removedModules,
    ...(change.category === undefined ? {} : { category: change.category }),
  }
}

/** A lesson file's title line to write, with the version it was read at. */
interface TitleWrite {
  path: VaultPath
  text: string
  next: string
  stat: Stat
}

export async function updateCourse(
  vault: OpenedVault,
  input: UpdateCourseInput,
  now: Date = new Date(),
): Promise<ToolOutput> {
  const course = await findCourse(vault.index(), input.course)
  const read = await vault.fs.readText(course.path)
  const name = `O curso "${oneLine(course.title)}"`
  await checkRevision(input.revision, read.text, `${name} (course.md)`, 'get_course')
  if (read.stat.size !== course.size || read.stat.mtime !== course.mtime) {
    throw new ToolStateError(
      `${name} mudou enquanto era lido. Nada foi gravado. Chame get_course de novo.`,
    )
  }
  const planned = await plan(vault, course, read.text, input)

  // Lesson files touched after course.md: read and checked now, before anything is written.
  const titles: TitleWrite[] = []
  const notes: string[] = []
  for (const retitle of planned.retitles) {
    const path = await courseLessonFile(vault.fs, course.path, retitle.target)
    if (path === null) continue
    const file = await vault.fs.readText(path)
    if (lessonOwnership({ path: course.path, text: read.text }, path, file.text) !== null) {
      notes.push(`O título de ${path} mudou só no sumário (o arquivo não é uma aula deste curso).`)
      continue
    }
    const edited = setFrontmatterText(file.text, 'title', retitle.title)
    if (!edited.ok) {
      notes.push(`O título dentro de ${path} não pôde ser editado; ele mudou só no sumário.`)
    } else if (edited.changed) {
      titles.push({ path, text: file.text, next: edited.text, stat: file.stat })
    }
  }
  const moves: VaultPath[] = []
  for (const removal of planned.removals) {
    const path = await courseLessonFile(vault.fs, course.path, removal.target)
    if (path === null) continue
    const file = await vault.fs.readText(path)
    const kept = lessonOwnership({ path: course.path, text: read.text }, path, file.text)
    if (kept === null) moves.push(path)
    else if (!removal.linked) {
      throw new ToolInputError(
        `${path} não é uma aula deste curso; o servidor não o tira da pasta. Nada foi gravado.`,
      )
    } else
      notes.push(
        `${path} saiu do sumário e ficou onde está (não é um arquivo de aula deste curso).`,
      )
  }

  const outlineChanged = planned.text !== read.text
  if (!outlineChanged && titles.length === 0 && moves.length === 0) {
    return {
      text: `Nada mudou: ${name.charAt(0).toLowerCase()}${name.slice(1)} já está assim.`,
      path: course.dir,
    }
  }

  // 1. course.md, once, over the version read.
  const previous: TrashItem[] = []
  if (outlineChanged) {
    previous.push(await keepPrevious(vault, course.path, read.text, now))
    try {
      await vault.fs.write(course.path, planned.text, { ifUnchanged: read.stat })
    } catch (error) {
      if (
        !isVaultFsError(error, 'changed') &&
        !isVaultFsError(error, 'exists') &&
        !isVaultFsError(error, 'not-found')
      ) {
        throw error
      }
      throw new ToolStateError(
        `O course.md de "${oneLine(course.title)}" mudou entre a leitura e a gravação (talvez no app): nada foi gravado no curso. Uma cópia da versão que você leu ficou na lixeira do cofre. Chame get_course de novo e refaça a mudança.`,
      )
    }
    const back = (await vault.fs.readText(course.path)).text
    const reread = await readCourse(vault.fs, course.dir)
    const asked =
      (input.title === undefined || reread.title === oneLine(input.title)) &&
      (input.level === undefined ||
        (reread.level ?? null) === (input.level === null ? null : oneLine(input.level))) &&
      (input.category === undefined ||
        (reread.category?.join('/') ?? null) === (planned.category?.join('/') ?? null))
    if (back !== planned.text || !asked) {
      throw new ToolStateError(
        `O course.md de "${oneLine(course.title)}" foi gravado, mas ao relê-lo o app não lê o que foi pedido. A versão anterior está na lixeira do cofre. Abra o curso no app para conferir; nenhuma aula foi movida.`,
      )
    }
  }

  // 2. and 3. Lesson files; a failure here is reported with what was done.
  const failed: string[] = []
  for (const title of titles) {
    try {
      previous.push(await keepPrevious(vault, title.path, title.text, now))
      await vault.fs.write(title.path, title.next, { ifUnchanged: title.stat })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      failed.push(
        `o título dentro de ${title.path} não mudou (${reason.slice(0, 120)}); para terminar, chame update_course de novo com o mesmo title dessa aula`,
      )
    }
  }
  const trashed: string[] = []
  for (const path of moves) {
    try {
      await moveToTrash(vault.fs, path, now)
      trashed.push(path)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      failed.push(
        `${path} saiu do sumário mas não foi para a lixeira (${reason.slice(0, 120)}); ele continua na pasta do curso. Para terminar, chame update_course de novo com removeLessons: ["${lessonTarget(path).split('/').pop() ?? ''}"]`,
      )
    }
  }

  const lines = [`Curso atualizado: ${course.dir} (a pasta mantém o nome).`]
  if (planned.removedModules.length > 0) {
    lines.push(
      `Módulos tirados (só o título; nenhuma aula se perde): ${planned.removedModules.map((module) => `"${module}"`).join(', ')}.`,
    )
  }
  const renamed = planned.retitles.filter(
    (retitle) =>
      retitle.changed || titles.some((title) => lessonTarget(title.path) === retitle.target),
  )
  if (renamed.length > 0) {
    lines.push(
      `Aulas renomeadas: ${renamed.map((retitle) => `${retitle.target} → "${retitle.title}"`).join(', ')}.`,
    )
  }
  if (trashed.length > 0) {
    lines.push(
      `Arquivos de aula movidos para a lixeira do cofre, como o app faz (restauráveis em Notas › Lixeira, de volta ao mesmo lugar): ${trashed.join(', ')}.`,
    )
  }
  const unlinked = planned.removals
    .filter((removal) => removal.linked)
    .map((removal) => removal.target)
  if (unlinked.length > 0) lines.push(`Tiradas do sumário: ${unlinked.join(', ')}.`)
  lines.push(...notes)
  lines.push(previousVersionNote(previous))
  if (failed.length > 0) {
    throw new ToolStateError(
      `${lines.join('\n')}\nMas a mudança parou no meio: ${failed.join('; ')}. O sumário já está como pedido e não aponta para nenhum arquivo que sumiu.`,
    )
  }
  return { text: lines.filter((line) => line !== '').join('\n'), path: course.dir }
}
