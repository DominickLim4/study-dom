import type { ReactNode } from 'react'
import { SETTINGS_SECTIONS } from '@/features/settings/sections'
import { settingsStrings } from '@/features/settings/strings'
import { TASK_VIEWS } from '@/features/tasks/views'
import type { VaultPath } from '@/platform/types'
import type { MenuBarContextItem, MenuBarEntry, MenuBarItem, MenuBarMenu } from '@/ui/MenuBar'
import { categoryTree, formatCourseCategory, shownNoteTitle, type CategoryNode } from '@/vault'
import { getModules, type ModuleMenu } from '@/kernel'
import { routeHref, routeOfPlace, type Route } from '@/app/router'
import {
  areaLabel,
  areaOf,
  areaRoute,
  countLabel,
  defaultNavLayout,
  isHideable,
  shownCount,
  type AreaActions,
  type AreaId,
  type NavLayout,
} from '@/app/shell/nav-model'
import { strings } from '@/app/strings'
import type { NavCounts } from '@/app/shell/NavList'
import { menubarStrings } from './strings'
import { MENU_CAP, type CourseSummary, type DeckFolderSummary, type MenuData } from './data'

// The menus of the menu bar, from the data read in the background (see data.ts). Every level is a
// place: a top item goes to its area, an item with a submenu to its own page (a category, a
// course, a folder), and each item inside to what it names.

const text = menubarStrings

/** With this many courses or fewer, Cursos lists them directly instead of by category. */
export const FEW_COURSES = 6

export interface MenuContext {
  /** The route on screen (the pane in focus). */
  route: Route
  /** Today's date, 'AAAA-MM-DD': a daily note is listed by its day in words. */
  today: string
  counts: NavCounts
  go: (route: Route) => void
  openDaily: () => void
  /** Shows a folder of "Minhas notas": the notes area, with the folder open in the sidebar. */
  revealFolder: (path: VaultPath) => void
  /** The icon of each area shown, and of Configurações. */
  icons: Readonly<Record<AreaId, ReactNode>>
  /** The areas' order, groups and hidden ones; the default when absent. */
  layout?: NavLayout
  /** What a right click on a top item offers; without it, nothing. */
  areaActions?: AreaActions
  /** The menus of the modules whose code has arrived; a module without one has one item. */
  moduleMenus?: ReadonlyMap<string, ModuleMenu<unknown>>
}

type Item = MenuBarItem

const separator = (id: string): MenuBarEntry => ({ kind: 'separator', id })
const heading = (id: string, label: string): MenuBarEntry => ({ kind: 'heading', id, label })
const quiet = (id: string, label: string): Item => ({ kind: 'item', id, label, disabled: true })

function placeItem(context: MenuContext, id: string, label: string, route: Route): Item {
  return {
    kind: 'item',
    id,
    label,
    current: routeHref(route) === routeHref(context.route),
    onActivate: () => {
      context.go(route)
    },
  }
}

/** `items` cut to MENU_CAP, then "Ver todos (N)…" to where they all are. */
function capped(
  context: MenuContext,
  id: string,
  items: readonly MenuBarEntry[],
  all: Route,
): MenuBarEntry[] {
  if (items.length <= MENU_CAP) return [...items]
  return [
    ...items.slice(0, MENU_CAP),
    separator(`${id}-sep-all`),
    placeItem(context, `${id}-all`, text.seeAll(items.length), all),
  ]
}

function withMeta(item: Item, meta: string | undefined, name?: string): Item {
  if (meta === undefined) return item
  return name === undefined ? { ...item, meta } : { ...item, meta, name }
}

// ---- Hoje -------------------------------------------------------------------------------------

function homeEntries(context: MenuContext): MenuBarEntry[] {
  // Today's note is a note: it leaves with Notas.
  const notesShown = !(context.layout ?? defaultNavLayout()).hidden.has('notes')
  return [
    placeItem(context, 'home', text.home, { name: 'home' }),
    ...(notesShown
      ? [
          {
            kind: 'item',
            id: 'home-daily',
            label: text.daily,
            onActivate: context.openDaily,
          } as const,
        ]
      : []),
    placeItem(context, 'home-profile', text.profile, { name: 'profile' }),
  ]
}

function tasksEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const tasks = data.tasks
  const counts = {
    hoje: tasks?.today ?? null,
    proximas: tasks?.upcoming ?? null,
    'por-nota': tasks?.notes ?? null,
  }
  return TASK_VIEWS.map((view) => {
    const count = counts[view]
    const item = placeItem(context, `tasks-${view}`, text.tasks[view], { name: 'tasks', view })
    return count === null
      ? item
      : withMeta(item, count.toLocaleString('pt-BR'), text.tasksSpoken[view](count))
  })
}

function reviewEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const due = data.review ?? shownCount(context.counts.review) ?? 0
  if (data.review === null && context.counts.review === undefined) {
    return [quiet('review-loading', text.loading)]
  }
  if (due === 0) return [quiet('review-none', text.reviewNone)]
  return [
    withMeta(
      placeItem(context, 'review-now', text.reviewNow, { name: 'review', start: true }),
      due.toLocaleString('pt-BR'),
      text.reviewNowSpoken(due),
    ),
  ]
}

// ---- Biblioteca -------------------------------------------------------------------------------

function notesEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const notes = data.notes
  if (notes === null) return [quiet('notes-loading', text.loading)]
  const folder = (path: VaultPath, name: string, id: string): Item => ({
    kind: 'item',
    id,
    label: name,
    onActivate: () => {
      context.revealFolder(path)
    },
  })
  const folders: MenuBarEntry[] = notes.folders.map((top) => {
    const item = folder(top.path, top.name, `folder:${top.path}`)
    if (top.children.length === 0) return item
    return {
      ...item,
      children: () =>
        capped(
          context,
          `folder:${top.path}`,
          top.children.map((child) => folder(child.path, child.name, `folder:${child.path}`)),
          { name: 'notes', resume: false },
        ),
    }
  })
  const recent = notes.recent.map((note) =>
    placeItem(context, `note:${note.path}`, shownNoteTitle(note, context.today), {
      name: 'note',
      path: note.path,
    }),
  )
  const entries: MenuBarEntry[] = []
  if (folders.length > 0) {
    entries.push(
      heading('notes-mine', text.myNotes),
      ...capped(context, 'folders', folders, { name: 'notes', resume: false }),
    )
  }
  if (recent.length > 0) {
    if (entries.length > 0) entries.push(separator('notes-sep'))
    entries.push(heading('notes-recent', text.recent), ...recent)
    if (notes.total > recent.length) {
      entries.push(
        separator('notes-sep-all'),
        placeItem(context, 'notes-all', text.allNotes, { name: 'notes', resume: false }),
      )
    }
  }
  return entries.length === 0 ? [quiet('notes-none', text.noNotes)] : entries
}

function courseItem(context: MenuContext, course: CourseSummary): Item {
  const route: Route = { name: 'course', dir: course.dir }
  const item = withMeta(
    placeItem(context, `course:${course.dir}`, course.title, route),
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
            : placeItem(context, `${course.dir}-next`, course.next.title, {
                name: 'course',
                dir: course.dir,
                lesson: course.next.target,
              }),
        )
      }
      entries.push(separator(`${course.dir}-sep`), heading(`${course.dir}-lessons`, text.lessons))
      course.lessons.forEach((lesson, index) => {
        const id = `${course.dir}-lesson-${String(index)}`
        if (lesson.path === null) {
          entries.push(withMeta(quiet(id, lesson.title), text.lessonPending))
          return
        }
        const item = placeItem(context, id, lesson.title, {
          name: 'course',
          dir: course.dir,
          lesson: lesson.target,
        })
        entries.push(lesson.done ? withMeta(item, text.lessonDone) : item)
      })
      if (course.lessonCount > course.lessons.length) {
        entries.push(
          separator(`${course.dir}-sep-all`),
          placeItem(context, `${course.dir}-all`, text.openCourse, route),
        )
      }
      return entries
    },
  }
}

function categoryItem(context: MenuContext, node: CategoryNode<CourseSummary>): Item {
  const category = formatCourseCategory(node.names)
  const label = node.names.at(-1) ?? ''
  const route: Route = { name: 'courses', category }
  return withMeta(
    {
      ...placeItem(context, `category:${node.key}`, label, route),
      children: () =>
        capped(
          context,
          `category:${node.key}`,
          [
            ...node.children.map((child) => categoryItem(context, child)),
            ...(node.children.length > 0 && node.items.length > 0
              ? [separator(`category:${node.key}-sep`)]
              : []),
            ...node.items.map((course) => courseItem(context, course)),
          ],
          route,
        ),
    },
    node.total.toLocaleString('pt-BR'),
    text.countSpoken(label, node.total),
  )
}

function coursesEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const courses = data.courses
  if (courses === null) return [quiet('courses-loading', text.loading)]
  if (courses.length === 0) return [quiet('courses-none', text.noCourses)]
  const all: Route = { name: 'courses' }
  const { root, uncategorized } = categoryTree(courses, (course) => course.category)
  if (courses.length <= FEW_COURSES || root.children.length === 0) {
    return capped(
      context,
      'courses',
      courses.map((course) => courseItem(context, course)),
      all,
    )
  }
  const entries: MenuBarEntry[] = root.children.map((node) => categoryItem(context, node))
  if (uncategorized.length > 0) {
    const route: Route = { name: 'courses', category: '' }
    entries.push(
      withMeta(
        {
          ...placeItem(context, 'category:none', text.noCategory, route),
          children: () =>
            capped(
              context,
              'category:none',
              uncategorized.map((course) => courseItem(context, course)),
              route,
            ),
        },
        uncategorized.length.toLocaleString('pt-BR'),
        text.countSpoken(text.noCategory, uncategorized.length),
      ),
    )
  }
  return capped(context, 'courses', entries, all)
}

function tracksEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const tracks = data.tracks
  if (tracks === null) return [quiet('tracks-loading', text.loading)]
  if (tracks.length === 0) return [quiet('tracks-none', text.noTracks)]
  return capped(
    context,
    'tracks',
    tracks.map((track) =>
      withMeta(
        placeItem(context, `track:${track.path}`, track.title, { name: 'track', path: track.path }),
        track.total === 0 ? undefined : text.progress(track.done, track.total),
        text.progressSpoken(track.title, track.done, track.total),
      ),
    ),
    { name: 'tracks' },
  )
}

function deckFolderEntries(context: MenuContext, folder: DeckFolderSummary): MenuBarEntry[] {
  const route: Route = { name: 'decks', category: folder.path }
  const folders = folder.children
    .filter((child) => child.decks > 0)
    .map((child) => deckFolderItem(context, child))
  const packs = folder.packs.map((pack) => {
    const item = placeItem(context, `deck:${pack.dir}`, pack.title, { name: 'deck', dir: pack.dir })
    return pack.due === 0
      ? item
      : withMeta(item, pack.due.toLocaleString('pt-BR'), text.dueSpoken(pack.title, pack.due))
  })
  return capped(
    context,
    `decks:${folder.path}`,
    [
      ...folders,
      ...(folders.length > 0 && packs.length > 0 ? [separator(`decks:${folder.path}-sep`)] : []),
      ...packs,
    ],
    route,
  )
}

function deckFolderItem(context: MenuContext, folder: DeckFolderSummary): Item {
  return withMeta(
    {
      ...placeItem(context, `decks:${folder.path}`, folder.name, {
        name: 'decks',
        category: folder.path,
      }),
      children: () => deckFolderEntries(context, folder),
    },
    folder.decks.toLocaleString('pt-BR'),
    text.countSpoken(folder.name, folder.decks),
  )
}

function decksEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const decks = data.decks
  if (decks === null) return [quiet('decks-loading', text.loading)]
  if (decks.decks === 0) return [quiet('decks-none', text.noDecks)]
  return deckFolderEntries(context, decks)
}

// ---- Prática, Escrita -------------------------------------------------------------------------

function problemsEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const problems = data.problems
  if (problems === null) return [quiet('problems-loading', text.loading)]
  if (problems.total === 0) return [quiet('problems-none', text.noProblems)]
  const all: Route = { name: 'problems' }
  const byTopic: Item = {
    ...placeItem(context, 'problems-topics', text.byTopic, all),
    current: false,
    children: () =>
      problems.topics.length === 0
        ? [quiet('problems-topics-none', text.noTopics)]
        : capped(
            context,
            'problems-topics',
            problems.topics.map((topic) =>
              withMeta(
                placeItem(context, `topic:${topic.label}`, topic.label, {
                  name: 'problems',
                  topic: topic.label,
                }),
                topic.count.toLocaleString('pt-BR'),
                text.countSpoken(topic.label, topic.count),
              ),
            ),
            all,
          ),
  }
  const byDifficulty: Item = {
    ...placeItem(context, 'problems-difficulty', text.byDifficulty, all),
    current: false,
    children: () =>
      problems.difficulties.map(({ value, count }) =>
        withMeta(
          placeItem(context, `difficulty:${value}`, text.difficulty[value], {
            name: 'problems',
            difficulty: value,
          }),
          count.toLocaleString('pt-BR'),
          text.countSpoken(text.difficulty[value], count),
        ),
      ),
  }
  const entries: MenuBarEntry[] = [byTopic, byDifficulty]
  if (problems.recent.length > 0) {
    entries.push(
      separator('problems-sep'),
      heading('problems-recent', text.recent),
      ...problems.recent.map((problem) =>
        placeItem(context, `problem:${problem.dir}`, problem.title, {
          name: 'problem',
          dir: problem.dir,
        }),
      ),
    )
  }
  return entries
}

function questionsEntries(context: MenuContext): MenuBarEntry[] {
  return [placeItem(context, 'questions', text.questionBank, { name: 'questions' })]
}

function blogEntries(context: MenuContext, data: MenuData): MenuBarEntry[] {
  const blog = data.blog
  if (blog === null) return [quiet('blog-loading', text.loading)]
  const home: Route = { name: 'blog', label: null, month: null, page: 1 }
  const labels: Item = {
    ...placeItem(context, 'blog-labels', text.labels, home),
    current: false,
    children: () =>
      blog.labels.length === 0
        ? [quiet('blog-labels-none', text.noLabels)]
        : capped(
            context,
            'blog-labels',
            blog.labels.map((label) =>
              withMeta(
                placeItem(context, `label:${label.label}`, label.label, {
                  name: 'blog',
                  label: label.label,
                  month: null,
                  page: 1,
                }),
                label.count.toLocaleString('pt-BR'),
                text.countSpoken(label.label, label.count),
              ),
            ),
            home,
          ),
  }
  const entries: MenuBarEntry[] = [
    labels,
    separator('blog-sep'),
    heading('blog-recent', text.recent),
  ]
  if (blog.recent.length === 0) entries.push(quiet('blog-none', text.noPosts))
  else {
    entries.push(
      ...blog.recent.map((post) =>
        placeItem(context, `post:${post.path}`, post.title, { name: 'post', path: post.path }),
      ),
    )
  }
  return entries
}

function settingsEntries(context: MenuContext): MenuBarEntry[] {
  return SETTINGS_SECTIONS.map((section) =>
    placeItem(context, `settings-${section}`, settingsStrings.sections[section], {
      name: 'settings',
      section,
    }),
  )
}

/** The menu of each area of the app; a module's comes from the module (moduleEntries). */
const ENTRIES: Readonly<Record<AreaId, (context: MenuContext, data: MenuData) => MenuBarEntry[]>> =
  {
    home: homeEntries,
    tasks: tasksEntries,
    review: reviewEntries,
    notes: notesEntries,
    courses: coursesEntries,
    tracks: tracksEntries,
    decks: decksEntries,
    problems: problemsEntries,
    questions: questionsEntries,
    blog: blogEntries,
    settings: settingsEntries,
  }

/**
 * A module's menu: what it declares, made with its location on screen and items that go to its
 * places. Until its code arrives, or when it cannot, one item to the area (its name).
 */
function moduleEntries(context: MenuContext, name: AreaId, label: string): MenuBarEntry[] {
  const own = context.moduleMenus?.get(name)
  const location = getModules().byId(name)?.route?.location
  if (own === undefined || location === undefined) {
    return [placeItem(context, name, label, areaRoute(name))]
  }
  const route = context.route
  const here =
    route.name === 'module' && route.module === name
      ? location.parse(route.path, route.query)
      : null
  return [
    ...own.entries({
      here,
      item: (id, itemLabel, place) => {
        const { path, query } = location.format(place)
        return placeItem(
          context,
          id,
          itemLabel,
          routeOfPlace({ name: 'module', module: name, path, query }),
        )
      },
    }),
  ]
}

/** A right click on a top item: hide its area (not Início or Configurações), organize them all. */
function contextItems(context: MenuContext, name: AreaId): MenuBarContextItem[] | undefined {
  const actions = context.areaActions
  if (actions === undefined) return undefined
  const organize: MenuBarContextItem = {
    id: 'organize',
    label: strings.nav.organize,
    onSelect: actions.organize,
  }
  if (name === 'settings' || !isHideable(name)) return [organize]
  return [
    {
      id: 'hide',
      label: strings.nav.hide(areaLabel(name)),
      onSelect: () => {
        actions.hide(name)
      },
    },
    organize,
  ]
}

/** The bar's top items, in the layout's order of groups, Configurações at the end. */
export function buildMenus(data: MenuData, context: MenuContext): MenuBarMenu[] {
  const area = areaOf(context.route)
  const menus: MenuBarMenu[] = []
  for (const group of (context.layout ?? defaultNavLayout()).groups) {
    group.items.forEach((name, index) => {
      const label = areaLabel(name)
      const count = name === 'tasks' || name === 'review' ? shownCount(context.counts[name]) : null
      const menu: MenuBarMenu = {
        id: name,
        label,
        icon: context.icons[name],
        current: area === name,
        groupStart: index === 0 && menus.length > 0,
        onActivate: () => {
          context.go(areaRoute(name))
        },
        entries: () =>
          // Own entries only: a module's id may be the name of an object's property ('constructor').
          (Object.hasOwn(ENTRIES, name) ? ENTRIES[name] : undefined)?.(context, data) ??
          moduleEntries(context, name, label),
      }
      const items = contextItems(context, name)
      if (items !== undefined) menu.context = items
      if (count !== null && (name === 'tasks' || name === 'review')) {
        menu.meta = count.toLocaleString('pt-BR')
        menu.name = `${label}${countLabel(name, count)}`
      }
      menus.push(menu)
    })
  }
  const settings: MenuBarMenu = {
    id: 'settings',
    label: areaLabel('settings'),
    icon: context.icons['settings'],
    current: area === 'settings',
    end: true,
    onActivate: () => {
      context.go(areaRoute('settings'))
    },
    entries: () => settingsEntries(context),
  }
  const items = contextItems(context, 'settings')
  if (items !== undefined) settings.context = items
  menus.push(settings)
  return menus
}
