import type { ModuleMenu, ModuleMenuContext } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import {
  heading,
  quiet,
  separator,
  withMeta,
  type MenuBarEntry,
  type MenuBarItem,
} from '@/ui/menu-bar-entries'
import { categoryTree, formatCourseCategory, type CategoryNode, type IndexedCourse } from '@/vault'
import type { CoursesLocation } from './places'

// Cursos' menu in the menu bar: with a few courses, the courses themselves; with more, their
// categories (submenus, each a place), then the courses, then each course's next lesson and its
// lessons. Read in the background from the vault's index, again after a lesson is done (the event
// log), so this file loads when the bar is shown, never with the module's definition.

const number = (n: number) => n.toLocaleString('pt-BR')

const text = {
  reading: 'Lendo…',
  none: 'Nenhum curso ainda',
  noCategory: 'Sem categoria',
  nextLesson: 'Próxima aula',
  lessons: 'Aulas',
  allDone: 'Todas as aulas concluídas',
  noLessons: 'O sumário ainda não tem aulas',
  lessonDone: 'concluída',
  lessonPending: 'a gerar',
  openCourse: 'Ver o curso inteiro…',
  /** "1/4": the lessons done of a course. */
  progress: (done: number, total: number) => `${number(done)}/${number(total)}`,
  progressSpoken: (label: string, done: number, total: number) =>
    `${label}, ${number(done)} de ${number(total)}`,
  /** "Backend, 4": a category and how many courses are in it, as said. */
  countSpoken: (label: string, n: number) => `${label}, ${number(n)}`,
}

/** With this many courses or fewer, the menu lists them directly instead of by category. */
export const FEW_COURSES = 6

/** The lessons a course's submenu lists before "Ver o curso inteiro…". */
const LESSONS_LISTED = 12

/** What the menu lists of a course. */
export interface CourseSummary {
  dir: VaultPath
  title: string
  category?: string[]
  done: number
  total: number
  /** `target` is the lesson's outline target, its place on the course screen. */
  next: { title: string; target: string; path: VaultPath | null } | null
  /** The first LESSONS_LISTED lessons; `path` null for one not written yet. */
  lessons: { title: string; target: string; path: VaultPath | null; done: boolean }[]
  lessonCount: number
}

export function courseSummary(course: IndexedCourse): CourseSummary {
  const nextLesson =
    course.next === null
      ? null
      : (course.lessons.find((lesson) => lesson.target === course.next?.target) ?? null)
  const summary: CourseSummary = {
    dir: course.dir,
    title: course.title,
    done: course.done,
    total: course.total,
    next:
      nextLesson === null
        ? null
        : { title: nextLesson.title, target: nextLesson.target, path: nextLesson.path },
    lessons: course.lessons.slice(0, LESSONS_LISTED).map((lesson) => ({
      title: lesson.title,
      target: lesson.target,
      path: lesson.path,
      done: lesson.done,
    })),
    lessonCount: course.lessons.length,
  }
  if (course.category !== undefined) summary.category = [...course.category]
  return summary
}

type Context = ModuleMenuContext<CoursesLocation>

const ALL: CoursesLocation = { screen: 'list' }

function courseItem(context: Context, course: CourseSummary): MenuBarItem {
  const place: CoursesLocation = { screen: 'course', dir: course.dir }
  const lessonAt = (target: string): CoursesLocation => ({
    screen: 'course',
    dir: course.dir,
    lesson: target,
  })
  const item = withMeta(
    context.item(`course:${course.dir}`, course.title, place),
    course.total === 0 ? undefined : text.progress(course.done, course.total),
    text.progressSpoken(course.title, course.done, course.total),
  )
  return {
    ...item,
    children: () => {
      if (course.lessonCount === 0) return [quiet(`${course.dir}-none`, text.noLessons)]
      const entries: MenuBarEntry[] = []
      if (course.next === null) entries.push(quiet(`${course.dir}-done`, text.allDone))
      else {
        entries.push(heading(`${course.dir}-next-h`, text.nextLesson))
        entries.push(
          course.next.path === null
            ? withMeta(quiet(`${course.dir}-next`, course.next.title), text.lessonPending)
            : context.item(`${course.dir}-next`, course.next.title, lessonAt(course.next.target)),
        )
      }
      entries.push(separator(`${course.dir}-sep`), heading(`${course.dir}-lessons`, text.lessons))
      course.lessons.forEach((lesson, index) => {
        const id = `${course.dir}-lesson-${String(index)}`
        if (lesson.path === null) {
          entries.push(withMeta(quiet(id, lesson.title), text.lessonPending))
          return
        }
        const item = context.item(id, lesson.title, lessonAt(lesson.target))
        entries.push(lesson.done ? withMeta(item, text.lessonDone) : item)
      })
      if (course.lessonCount > course.lessons.length) {
        entries.push(
          separator(`${course.dir}-sep-all`),
          context.item(`${course.dir}-all`, text.openCourse, place),
        )
      }
      return entries
    },
  }
}

function categoryItem(context: Context, node: CategoryNode<CourseSummary>): MenuBarItem {
  const label = node.names.at(-1) ?? ''
  const place: CoursesLocation = { screen: 'list', category: formatCourseCategory(node.names) }
  return withMeta(
    {
      ...context.item(`category:${node.key}`, label, place),
      children: () =>
        context.capped(
          `category:${node.key}`,
          [
            ...node.children.map((child) => categoryItem(context, child)),
            ...(node.children.length > 0 && node.items.length > 0
              ? [separator(`category:${node.key}-sep`)]
              : []),
            ...node.items.map((course) => courseItem(context, course)),
          ],
          place,
        ),
    },
    number(node.total),
    text.countSpoken(label, node.total),
  )
}

export const menu: ModuleMenu<CoursesLocation, CourseSummary[]> = {
  read: async ({ index }) => (await index.courses()).map(courseSummary),
  // A lesson done changes a course's progress and its next lesson.
  log: true,
  entries: (context, courses) => {
    if (courses === null) return [quiet('courses-loading', text.reading)]
    if (courses.length === 0) return [quiet('courses-none', text.none)]
    const { root, uncategorized } = categoryTree(courses, (course) => course.category)
    if (courses.length <= FEW_COURSES || root.children.length === 0) {
      return context.capped(
        'courses',
        courses.map((course) => courseItem(context, course)),
        ALL,
      )
    }
    const entries: MenuBarEntry[] = root.children.map((node) => categoryItem(context, node))
    if (uncategorized.length > 0) {
      const place: CoursesLocation = { screen: 'list', category: '' }
      entries.push(
        withMeta(
          {
            ...context.item('category:none', text.noCategory, place),
            children: () =>
              context.capped(
                'category:none',
                uncategorized.map((course) => courseItem(context, course)),
                place,
              ),
          },
          number(uncategorized.length),
          text.countSpoken(text.noCategory, uncategorized.length),
        ),
      )
    }
    return context.capped('courses', entries, ALL)
  },
}
