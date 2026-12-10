import { useSyncExternalStore } from 'react'
import { SETTINGS_SECTIONS, type SettingsSection } from '@/features/settings/sections'
import { isTaskView, type TaskViewName } from '@/features/tasks/views'
import { getModules, moduleSlug, type Navigation, type Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import {
  DIFFICULTIES,
  formatCourseCategory,
  normalizePath,
  parseCourseCategory,
  type Difficulty,
} from '@/vault'

// Hash routes: the same static build works under any subpath (GitHub Pages) and in a desktop shell.
// A few destinations do not need a routing library; this file is the only place that knows the URLs,
// except a module's own below its segment, which its `route.location` reads and writes.

export type Route =
  | { name: 'home' }
  | { name: 'settings'; section: SettingsSection }
  /** The notes area: `resume` shows the note last open, if any; otherwise the recent notes. */
  | { name: 'notes'; resume: boolean }
  | { name: 'note'; path: VaultPath }
  /** The notes area's Trash: what was deleted, to restore or to empty. */
  | { name: 'trash' }
  /** A file of the vault that is not a note (an image, a PDF), shown in the notes area. */
  | { name: 'file'; path: VaultPath }
  /** A drawing of the vault (`.excalidraw`), in Excalidraw. */
  | { name: 'drawing'; path: VaultPath }
  /** Tarefas; without a view, the one used last on this device. */
  | { name: 'tasks'; view: TaskViewName | null }
  /** Problemas: the list of problems, filtered by a topic or a difficulty when given. */
  | { name: 'problems'; topic?: string; difficulty?: Difficulty }
  /**
   * Questões: the bank of questions, or one topic's questions when `topic` is given (a file under
   * questions/, or a lesson of a course with questions).
   */
  | { name: 'questions'; topic?: VaultPath }
  /** A problem's workspace; `dir` is 'problems/<folder>'. */
  | { name: 'problem'; dir: VaultPath }
  /**
   * Cursos: the list of courses; with `category` ('Backend/Python'), the courses of that category
   * and below it; '' for the courses without one.
   */
  | { name: 'courses'; category?: string }
  /**
   * The course screen: the topics at the side and, in the middle, the course's presentation or,
   * with `lesson`, one of its lessons (the outline's link target, its file name without '.md').
   * `dir` is 'courses/<folder>'. With `module`, the presentation is shown at that module of its
   * outline (a '## ' heading of course.md). With `write`, the screen is in its write mode (the
   * lesson in the editor, the topics as the course's structure); reading is the default.
   */
  | { name: 'course'; dir: VaultPath; module?: string; lesson?: string; write?: boolean }
  /** Trilhas: the list of tracks. */
  | { name: 'tracks' }
  /** A track: its items; `path` is its note under tracks/. */
  | { name: 'track'; path: VaultPath }
  /** Revisão; `start` begins a session at once (the "Começar revisão" command). */
  | { name: 'review'; start: boolean }
  /** Estudar agora: the guided session (reviews, a problem, the next lesson) and its summary. */
  | { name: 'study' }
  /**
   * Leituras: the reading queue (notes with `type: reading`), by state; with `reading`, shown at
   * that reading (its note's path), the row brought into view and focused.
   */
  | { name: 'readings'; reading?: VaultPath }
  /** Saúde dos dados: what to tidy in the vault (broken links, orphan notes, broken cards…). */
  | { name: 'health' }
  /** Flashcards: the packs of a category; `category` is 'flashcards' or 'flashcards/<folders>'. */
  | { name: 'decks'; category: VaultPath }
  /** A flashcard pack; `dir` is 'flashcards/<categories>/<pack>'. */
  | { name: 'deck'; dir: VaultPath }
  /** The blog: its posts, or a label's or a month's ('AAAA-MM'), a page of them (from 1). */
  | { name: 'blog'; label: string | null; month: string | null; page: number }
  /** A post of the blog, in the blog's layout; `path` is its note under blog/. */
  | { name: 'post'; path: VaultPath }
  /** Perfil: who, the numbers, the year of study, badges, points and history. */
  | { name: 'profile' }
  /**
   * A module's screen ('#/<slug>/<path>?<query>'): its path, decoded, and the part after '?', both
   * as the module's own `format` writes them (see moduleRoute).
   */
  | { name: 'module'; module: string; path: readonly string[]; query: string }

const SETTINGS_PATH = '/configuracoes'
const NOTES_PATH = '/notes'
const RECENT_QUERY = '?recentes'
const TRASH_QUERY = '?lixeira'
const FILES_PATH = '/arquivos'
const DRAWINGS_PATH = '/desenhos'
const TASKS_PATH = '/tasks'
const PROBLEMS_PATH = '/problems'
const PROBLEMS_DIR = 'problems'
const QUESTIONS_PATH = '/questions'
const TOPIC_SEGMENT = '/tema/'
const COURSES_PATH = '/courses'
const COURSES_DIR = 'courses'
const TRACKS_PATH = '/tracks'
const TRACKS_DIR = 'tracks'
const REVIEW_PATH = '/review'
const STUDY_PATH = '/estudar'
const READINGS_PATH = '/leituras'
const HEALTH_PATH = '/saude'
const PROFILE_PATH = '/perfil'
const DECKS_PATH = '/flashcards'
const DECKS_DIR = 'flashcards'
const CATEGORY_SEGMENT = '/c/'
const PACK_SEGMENT = '/p/'
const START_QUERY = '?comecar'
const BLOG_PATH = '/blog'
const BLOG_DIR = 'blog'
const POST_SEGMENT = '/post/'
const LABEL_PARAM = 'marcador'
const MONTH_PARAM = 'mes'
const PAGE_PARAM = 'pagina'
const CATEGORY_PARAM = 'categoria'
const NO_CATEGORY_PARAM = 'sem-categoria'
const MODULE_PARAM = 'modulo'
const WRITE_PARAM = 'escrever'
const MAX_MODULE_LENGTH = 300
const MAX_LESSON_LENGTH = 300
const TOPIC_PARAM = 'topico'
const DIFFICULTY_PARAM = 'dificuldade'
const MAX_TOPIC_LENGTH = 100
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/u
const MAX_LABEL_LENGTH = 60

/** The first segments of the app's own routes: no module may take one (see src/app/modules.ts). */
export const CORE_SLUGS: readonly string[] = [
  SETTINGS_PATH,
  NOTES_PATH,
  FILES_PATH,
  DRAWINGS_PATH,
  TASKS_PATH,
  PROBLEMS_PATH,
  QUESTIONS_PATH,
  COURSES_PATH,
  TRACKS_PATH,
  REVIEW_PATH,
  STUDY_PATH,
  READINGS_PATH,
  HEALTH_PATH,
  PROFILE_PATH,
  DECKS_PATH,
  BLOG_PATH,
].map((path) => path.slice(1))

/** The blog's home from the query after '/blog' ('?marcador=…&mes=…&pagina=…'). */
function blogRoute(query: string): Route {
  const params = new URLSearchParams(query)
  const label = params.get(LABEL_PARAM)?.trim() ?? ''
  const month = params.get(MONTH_PARAM) ?? ''
  const page = Number(params.get(PAGE_PARAM) ?? '1')
  return {
    name: 'blog',
    label: label === '' || label.length > MAX_LABEL_LENGTH ? null : label,
    month: MONTH.test(month) ? month : null,
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  }
}

/** Cursos from the query after '/courses' ('?categoria=Backend%2FPython' or '?sem-categoria'). */
function coursesRoute(query: string): Route {
  const params = new URLSearchParams(query)
  if (params.has(NO_CATEGORY_PARAM)) return { name: 'courses', category: '' }
  const names = parseCourseCategory(params.get(CATEGORY_PARAM) ?? '')
  return names === null
    ? { name: 'courses' }
    : { name: 'courses', category: formatCourseCategory(names) }
}

/** Problemas from the query after '/problems' ('?topico=grafos&dificuldade=easy'). */
function problemsRoute(query: string): Route {
  const params = new URLSearchParams(query)
  const route: Route = { name: 'problems' }
  const topic = params.get(TOPIC_PARAM)?.replace(/\s+/gu, ' ').trim() ?? ''
  if (topic !== '' && topic.length <= MAX_TOPIC_LENGTH) route.topic = topic
  const difficulty = DIFFICULTIES.find((value) => value === params.get(DIFFICULTY_PARAM))
  if (difficulty !== undefined) route.difficulty = difficulty
  return route
}

function isSection(value: string): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value)
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

/** A vault path from its encoded segments; null unless it is a valid path to a file. */
function filePath(encoded: string): VaultPath | null {
  const segments = encoded.split('/').map(decode)
  if (segments.some((segment) => segment === null)) return null
  try {
    const path = normalizePath(segments.join('/'))
    return path === '' ? null : path
  } catch {
    return null
  }
}

/** A note's path from its encoded segments; null unless it is a valid vault path to a note. */
function notePath(encoded: string): VaultPath | null {
  const path = filePath(encoded)
  return path !== null && /\.md$/i.test(path) ? path : null
}

const DRAWING = /\.excalidraw$/i

/** The route that shows a file of the vault: a note, a drawing, or any other file. */
export function routeForFile(path: VaultPath): Route {
  if (/\.md$/i.test(path)) return { name: 'note', path }
  if (DRAWING.test(path)) return { name: 'drawing', path }
  return { name: 'file', path }
}

/** '<root>/<folder>' from one encoded segment; null unless it is one valid folder name. */
function folderIn(root: string, encoded: string): VaultPath | null {
  const name = decode(encoded)
  if (name === null || name === '' || name.includes('/')) return null
  try {
    const dir = normalizePath(`${root}/${name}`)
    return dir.split('/').length === 2 ? dir : null
  } catch {
    return null
  }
}

/** 'flashcards/<folders>' from encoded segments, at least `min` folders deep; null if invalid. */
function decksPath(encoded: string, min: number): VaultPath | null {
  const path = filePath(`${DECKS_DIR}/${encoded.replace(/\/+$/, '')}`)
  if (path === null) return null
  return path.split('/').length > min && path.split('/')[0] === DECKS_DIR ? path : null
}

function encodePath(path: VaultPath): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

/** The route of a module's place, in the form the module writes it; null for an unknown module. */
function moduleRouteOf(id: string, path: readonly string[], query: string): Route | null {
  const location = getModules().byId(id)?.route?.location
  if (location === undefined) return null
  const formatted = location.format(location.parse(path, query))
  return { name: 'module', module: id, path: [...formatted.path], query: formatted.query }
}

const MODULE_SEGMENT = /^\/([a-z][a-z0-9-]*)(?=$|[/?])/

/**
 * The route of an address under a module's URL segment; null when no module has the segment. The
 * module reads its path (decoded, one string per segment) and the part after '?', then writes them
 * back: what it does not understand is left out, and the address is shown in its right form (the
 * panes put it back in the address bar). A path that cannot be decoded is read as no path.
 */
function moduleRoute(raw: string): Route | null {
  const match = MODULE_SEGMENT.exec(raw)
  const slug = match?.[1]
  if (match === null || slug === undefined) return null
  const definition = getModules().bySlug(slug)
  if (definition === undefined) return null
  const rest = raw.slice(match[0].length)
  const mark = rest.indexOf('?')
  const query = mark === -1 ? '' : rest.slice(mark + 1)
  const text = (mark === -1 ? rest : rest.slice(0, mark)).replace(/^\//, '').replace(/\/+$/, '')
  const segments = text === '' ? [] : text.split('/').map(decode)
  const path = segments.every((segment) => segment !== null) ? segments : []
  return moduleRouteOf(definition.id, path, query)
}

/** Unknown paths fall back to Início; '/configuracoes' alone opens its first section. */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  const routed = moduleRoute(raw)
  if (routed !== null) return routed
  if (raw === NOTES_PATH + RECENT_QUERY) return { name: 'notes', resume: false }
  if (raw === NOTES_PATH + TRASH_QUERY) return { name: 'trash' }
  if (raw.startsWith(`${FILES_PATH}/`)) {
    const path = filePath(raw.slice(FILES_PATH.length + 1))
    if (path === null) return { name: 'notes', resume: true }
    return routeForFile(path)
  }
  if (raw.startsWith(`${DRAWINGS_PATH}/`)) {
    const path = filePath(raw.slice(DRAWINGS_PATH.length + 1))
    if (path === null) return { name: 'notes', resume: true }
    return routeForFile(path)
  }
  if (raw === PROBLEMS_PATH || raw === `${PROBLEMS_PATH}/`) return { name: 'problems' }
  if (raw.startsWith(`${PROBLEMS_PATH}?`)) return problemsRoute(raw.slice(PROBLEMS_PATH.length + 1))
  if (raw.startsWith(`${PROBLEMS_PATH}/`)) {
    const dir = folderIn(PROBLEMS_DIR, raw.slice(PROBLEMS_PATH.length + 1).replace(/\/+$/, ''))
    return dir === null ? { name: 'problems' } : { name: 'problem', dir }
  }
  if (raw === QUESTIONS_PATH || raw === `${QUESTIONS_PATH}/`) return { name: 'questions' }
  if (raw.startsWith(QUESTIONS_PATH + TOPIC_SEGMENT)) {
    const topic = notePath(raw.slice(QUESTIONS_PATH.length + TOPIC_SEGMENT.length))
    return topic === null ? { name: 'questions' } : { name: 'questions', topic }
  }
  if (raw === TRACKS_PATH || raw === `${TRACKS_PATH}/`) return { name: 'tracks' }
  if (raw.startsWith(`${TRACKS_PATH}/`)) {
    const path = notePath(`${TRACKS_DIR}/${raw.slice(TRACKS_PATH.length + 1)}`)
    return path === null ? { name: 'tracks' } : { name: 'track', path }
  }
  if (raw === DECKS_PATH || raw === `${DECKS_PATH}/`) {
    return { name: 'decks', category: DECKS_DIR }
  }
  if (raw.startsWith(DECKS_PATH + CATEGORY_SEGMENT)) {
    const category = decksPath(raw.slice(DECKS_PATH.length + CATEGORY_SEGMENT.length), 1)
    return { name: 'decks', category: category ?? DECKS_DIR }
  }
  if (raw.startsWith(DECKS_PATH + PACK_SEGMENT)) {
    const dir = decksPath(raw.slice(DECKS_PATH.length + PACK_SEGMENT.length), 1)
    return dir === null ? { name: 'decks', category: DECKS_DIR } : { name: 'deck', dir }
  }
  if (raw.startsWith(BLOG_PATH + POST_SEGMENT)) {
    const path = notePath(`${BLOG_DIR}/${raw.slice(BLOG_PATH.length + POST_SEGMENT.length)}`)
    return path?.split('/')[0] === BLOG_DIR ? { name: 'post', path } : blogRoute('')
  }
  if (raw === BLOG_PATH || raw === `${BLOG_PATH}/` || raw.startsWith(`${BLOG_PATH}?`)) {
    const query = raw.indexOf('?')
    return blogRoute(query === -1 ? '' : raw.slice(query + 1))
  }
  if (raw === REVIEW_PATH || raw === `${REVIEW_PATH}/`) return { name: 'review', start: false }
  if (raw === REVIEW_PATH + START_QUERY) return { name: 'review', start: true }
  if (raw === STUDY_PATH || raw === `${STUDY_PATH}/`) return { name: 'study' }
  if (raw === READINGS_PATH || raw === `${READINGS_PATH}/`) return { name: 'readings' }
  if (raw.startsWith(`${READINGS_PATH}/`)) {
    const reading = notePath(raw.slice(READINGS_PATH.length + 1))
    return reading === null ? { name: 'readings' } : { name: 'readings', reading }
  }
  if (raw === HEALTH_PATH || raw === `${HEALTH_PATH}/`) return { name: 'health' }
  if (raw === COURSES_PATH || raw === `${COURSES_PATH}/`) return { name: 'courses' }
  if (raw.startsWith(`${COURSES_PATH}?`)) return coursesRoute(raw.slice(COURSES_PATH.length + 1))
  if (raw.startsWith(`${COURSES_PATH}/`)) {
    const rest = raw.slice(COURSES_PATH.length + 1)
    const query = rest.indexOf('?')
    const place = (query === -1 ? rest : rest.slice(0, query)).replace(/\/+$/, '')
    // '<folder>' or '<folder>/<lesson>': the lesson is one encoded segment (its own slashes, if
    // any, are encoded).
    const slash = place.indexOf('/')
    const folder = slash === -1 ? place : place.slice(0, slash)
    const dir = folderIn(COURSES_DIR, folder)
    if (dir === null) return { name: 'courses' }
    const route: Route = { name: 'course', dir }
    const lesson = slash === -1 ? '' : (decode(place.slice(slash + 1))?.trim() ?? '')
    if (lesson !== '' && lesson.length <= MAX_LESSON_LENGTH) route.lesson = lesson
    const params = new URLSearchParams(query === -1 ? '' : rest.slice(query + 1))
    const module = params.get(MODULE_PARAM) ?? ''
    if (module.trim() !== '' && module.length <= MAX_MODULE_LENGTH) route.module = module.trim()
    if (params.has(WRITE_PARAM)) route.write = true
    return route
  }
  if (raw === NOTES_PATH || raw === `${NOTES_PATH}/`) return { name: 'notes', resume: true }
  if (raw.startsWith(`${NOTES_PATH}/`)) {
    const path = notePath(raw.slice(NOTES_PATH.length + 1))
    return path === null ? { name: 'notes', resume: true } : { name: 'note', path }
  }
  const path = (decode(raw) ?? '').replace(/\/+$/, '')
  if (path === TASKS_PATH) return { name: 'tasks', view: null }
  if (path.startsWith(`${TASKS_PATH}/`)) {
    const view = path.slice(TASKS_PATH.length + 1)
    return { name: 'tasks', view: isTaskView(view) ? view : null }
  }
  if (path === PROFILE_PATH) return { name: 'profile' }
  if (path === SETTINGS_PATH) return { name: 'settings', section: 'aparencia' }
  if (path.startsWith(`${SETTINGS_PATH}/`)) {
    const section = path.slice(SETTINGS_PATH.length + 1)
    if (isSection(section)) return { name: 'settings', section }
  }
  return { name: 'home' }
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/'
    case 'settings':
      return `#${SETTINGS_PATH}/${route.section}`
    case 'notes':
      return route.resume ? `#${NOTES_PATH}` : `#${NOTES_PATH}${RECENT_QUERY}`
    case 'note':
      return `#${NOTES_PATH}/${encodePath(route.path)}`
    case 'trash':
      return `#${NOTES_PATH}${TRASH_QUERY}`
    case 'file':
      return `#${FILES_PATH}/${encodePath(route.path)}`
    case 'drawing':
      return `#${DRAWINGS_PATH}/${encodePath(route.path)}`
    case 'tasks':
      return route.view === null ? `#${TASKS_PATH}` : `#${TASKS_PATH}/${route.view}`
    case 'problems': {
      const params = new URLSearchParams()
      if (route.topic !== undefined) params.set(TOPIC_PARAM, route.topic)
      if (route.difficulty !== undefined) params.set(DIFFICULTY_PARAM, route.difficulty)
      const query = params.toString()
      return query === '' ? `#${PROBLEMS_PATH}` : `#${PROBLEMS_PATH}?${query}`
    }
    case 'problem':
      return `#${PROBLEMS_PATH}/${encodeURIComponent(route.dir.slice(route.dir.indexOf('/') + 1))}`
    case 'questions':
      return route.topic === undefined
        ? `#${QUESTIONS_PATH}`
        : `#${QUESTIONS_PATH}${TOPIC_SEGMENT}${encodePath(route.topic)}`
    case 'tracks':
      return `#${TRACKS_PATH}`
    case 'track':
      return `#${TRACKS_PATH}/${encodePath(route.path.slice(route.path.indexOf('/') + 1))}`
    case 'review':
      return route.start ? `#${REVIEW_PATH}${START_QUERY}` : `#${REVIEW_PATH}`
    case 'study':
      return `#${STUDY_PATH}`
    case 'readings':
      return route.reading === undefined
        ? `#${READINGS_PATH}`
        : `#${READINGS_PATH}/${encodePath(route.reading)}`
    case 'health':
      return `#${HEALTH_PATH}`
    case 'decks': {
      const below = route.category.split('/').slice(1)
      return below.length === 0
        ? `#${DECKS_PATH}`
        : `#${DECKS_PATH}${CATEGORY_SEGMENT}${encodePath(below.join('/'))}`
    }
    case 'deck':
      return `#${DECKS_PATH}${PACK_SEGMENT}${encodePath(route.dir.split('/').slice(1).join('/'))}`
    case 'blog': {
      const params = new URLSearchParams()
      if (route.label !== null) params.set(LABEL_PARAM, route.label)
      if (route.month !== null) params.set(MONTH_PARAM, route.month)
      if (route.page > 1) params.set(PAGE_PARAM, String(route.page))
      const query = params.toString()
      return query === '' ? `#${BLOG_PATH}` : `#${BLOG_PATH}?${query}`
    }
    case 'post':
      return `#${BLOG_PATH}${POST_SEGMENT}${encodePath(route.path.slice(route.path.indexOf('/') + 1))}`
    case 'profile':
      return `#${PROFILE_PATH}`
    case 'courses':
      if (route.category === undefined) return `#${COURSES_PATH}`
      if (route.category === '') return `#${COURSES_PATH}?${NO_CATEGORY_PARAM}`
      return `#${COURSES_PATH}?${new URLSearchParams({ [CATEGORY_PARAM]: route.category }).toString()}`
    case 'course': {
      const folder = `#${COURSES_PATH}/${encodeURIComponent(route.dir.slice(route.dir.indexOf('/') + 1))}`
      const base =
        route.lesson === undefined ? folder : `${folder}/${encodeURIComponent(route.lesson)}`
      const params = new URLSearchParams()
      if (route.module !== undefined) params.set(MODULE_PARAM, route.module)
      // A flag without a value: '?escrever', or '?modulo=…&escrever'.
      const query = [params.toString(), route.write === true ? WRITE_PARAM : '']
        .filter((part) => part !== '')
        .join('&')
      return query === '' ? base : `${base}?${query}`
    }
    case 'module': {
      // A module no longer installed has no address: its route is Início's.
      const definition = getModules().byId(route.module)
      const slug = definition === undefined ? null : moduleSlug(definition)
      if (slug === null) return '#/'
      const path = route.path.map(encodeURIComponent).join('/')
      return `#/${slug}${path === '' ? '' : `/${path}`}${route.query === '' ? '' : `?${route.query}`}`
    }
  }
}

/**
 * The route that shows a place: a file as its kind is shown, a module's place in the form the
 * module writes it; a module that is not installed, Início.
 */
export function routeOfPlace(place: Place): Route {
  switch (place.name) {
    case 'home':
      return { name: 'home' }
    case 'note':
      return { name: 'note', path: place.path }
    case 'file':
      return routeForFile(place.path)
    case 'module':
      return moduleRouteOf(place.module, place.path ?? [], place.query ?? '') ?? { name: 'home' }
  }
}

/** The place a route shows; null for the app's screens that are not places. */
export function placeOfRoute(route: Route): Place | null {
  switch (route.name) {
    case 'home':
      return { name: 'home' }
    case 'note':
      return { name: 'note', path: route.path }
    case 'file':
    case 'drawing':
      return { name: 'file', path: route.path }
    case 'module':
      return { name: 'module', module: route.module, path: route.path, query: route.query }
    default:
      return null
  }
}

/** The navigation the shell installs for the modules (see src/app/modules.ts). */
export const appNavigation: Navigation = {
  href: (place) => routeHref(routeOfPlace(place)),
  go: (place, options) => {
    navigate(routeOfPlace(place), options)
  },
  focused: () => placeOfRoute(parseHash(location.hash)),
}

/** Goes to `route`; with `replace`, the current history entry is replaced instead of added to. */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const href = routeHref(route)
  if (location.hash === href) return
  if (options.replace === true) {
    history.replaceState(history.state, '', href)
    // replaceState does not announce the change; the route listeners still need to hear of it.
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    location.hash = href
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener)
  return () => {
    window.removeEventListener('hashchange', listener)
  }
}

const getHash = () => location.hash

/** The current route, from the location hash. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, () => '')
  return parseHash(hash)
}
