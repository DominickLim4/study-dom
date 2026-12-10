// Development page: the real app on an in-memory vault, so each screen can be looked at with its
// data. Not part of the app build. ?state=
//   first-run | home (default) | corrupt | newer
//   notes-empty | notes | note | conflict | missing | save-error
//   notes-personal (folders with icons and colours, separators, marked notes; -note: one open)
//   tree | trash | trash-empty | file-image | file-other | large | indexing | index-error
//   home-tasks | tasks-hoje | tasks-proximas | tasks-por-nota | tasks-none | tasks-indexing
//   tasks-error
//   panes-2 | panes-3 | panes-4 | panes-max (side by side; panes-max has one maximized)
//   drawing | drawing-note (a note embedding it, beside it) | drawing-conflict
//   problems (the list) | problem (Two Sum's workspace; its statement opens beside it when wide)
//   courses (the list) | course (a course's outline) | lesson (a lesson with its activities)
//   lesson-beside (the lesson with a note of one's own beside it)
//   course-reader (the course screen at a lesson of a course with three modules)
//   course-reader-overview (the same course's presentation)
//   review (before a session) | review-front | review-back | review-problem | review-summary
//   review-empty (no cards) | review-none-today (everything reviewed yesterday)
//   home-study (the retention line with weeks of history)
//   focus-running | focus-paused (a focus session in the top bar) | track | code-run
//   full (a vault with notes, daily notes, drawings, problems, a course, a track and cards: the
//   sidebar's notes view next to everything it leaves out; add &tree=all for every file)
//   started (Início right after the vault was created, with the first steps)
//   decks (three flashcard packs in two categories, one with images, on the Flashcards screen)
//   profile (Perfil with a name, a bio and a synthetic year of study)
//   profile-banner (the same with a banner image) | profile-broken (a banner file that is not one)
// &theme=<id> opens it in that theme (light, aurora, geada, dark, ardosia, madrugada, cerrado, system).
// &nav=menubar opens it with the menu bar instead of the sidebar.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { bootstrap } from '@/app/bootstrap'
import { startModules } from '@/app/modules'
import { layoutKey } from '@/app/panes/store'
import { NAV_MODE_KEY } from '@/app/shell/nav-mode'
import { THEME_KEY } from '@/app/theme/theme'
import { createMemoryPlatform, createMemoryRecoveryDevice } from '@/platform/memory/memory'
import { VaultFsError, type Platform, type VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache, createVault, moveToTrash } from '@/vault'
import { seedDeckSample } from '@/vault/testing/deck-sample'
import { syntheticVault } from '@/vault/testing/synthetic-vault'
import {
  GONE,
  GRAPHS,
  HEAPS,
  LONG_NOTE,
  leaveDraft,
  seedNotes,
  seedPersonalNotes,
  seedTree,
} from './notes-seed'
import { seedNotesWithoutTasks, seedTasks } from './tasks-seed'
import { BFS_DRAWING, BFS_NOTE, leaveDrawingDraft, seedDrawings } from './drawings-seed'
import { TWO_SUM_DIR, seedProblems } from './problems-seed'
import {
  COURSE_DIR,
  LESSON_WITH_ACTIVITIES,
  READER_DIR,
  READER_LESSON,
  seedCourseReader,
  seedCourses,
} from './courses-seed'
import { seedMenuBar } from './menubar-seed'
import { seedCards, seedDueProblem, seedReviewedYesterday } from './review-seed'
import {
  CODE_NOTE,
  TRACK,
  seedCodeNote,
  seedFocusSession,
  seedStudyLog,
  seedTrack,
} from './study-seed'
import { seedProfileBanner, seedProfileIdentity, seedProfileYear } from './profile-seed'

const state = new URL(location.href).searchParams.get('state') ?? 'home'
const device = createMemoryRecoveryDevice()
const memory = createMemoryPlatform({ recoveryDevice: device })
const fs = await memory.restoreVault()
if (fs === null) throw new Error('the memory platform always has a vault')

/** Writes to `path` fail as a full browser storage would. */
function failingWritesTo(base: VaultFS, path: string): VaultFS {
  return {
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    write: (target, data, opts) =>
      target === path
        ? Promise.reject(new VaultFsError('quota', target))
        : base.write(target, data, opts),
  }
}

/** What the index sees: reads that hang after the first `fast` notes (a scan in progress). */
function slowReads(base: VaultFS, fast: number): VaultFS {
  let reads = 0
  return {
    ...base,
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readBytes: (...args) => base.readBytes(...args),
    write: (...args) => base.write(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    readText: (path) => (reads++ < fast ? base.readText(path) : new Promise(() => undefined)),
  }
}

/** What the index sees: storage that refuses to list (a broken disk). */
function brokenListing(base: VaultFS): VaultFS {
  return {
    ...base,
    list: () => Promise.reject(new VaultFsError('unavailable', '')),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    write: (...args) => base.write(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
  }
}

let platform: Platform = memory
let indexFs: (fs: VaultFS) => VaultFS = (base) => base
const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/')
const routes: Record<string, string> = {
  'notes-empty': '#/notes',
  notes: '#/notes?recentes',
  'notes-personal': '#/notes?recentes',
  'notes-personal-note': `#/notes/${encode(GRAPHS)}`,
  note: `#/notes/${encode(LONG_NOTE)}`,
  tree: `#/notes/${encode(GRAPHS)}`,
  trash: '#/notes?lixeira',
  'trash-empty': '#/notes?lixeira',
  'file-image': '#/arquivos/attachments/bfs-camadas.png',
  'file-other': '#/arquivos/attachments/lista%20de%20exerc%C3%ADcios.pdf',
  large: '#/notes?recentes',
  indexing: '#/notes?recentes',
  'index-error': '#/notes?recentes',
  'tasks-hoje': '#/tasks/hoje',
  'tasks-proximas': '#/tasks/proximas',
  'tasks-por-nota': '#/tasks/por-nota',
  'tasks-none': '#/tasks/hoje',
  'tasks-indexing': '#/tasks/hoje',
  'tasks-error': '#/tasks/hoje',
  drawing: `#/desenhos/${encode(BFS_DRAWING)}`,
  'drawing-conflict': `#/desenhos/${encode(BFS_DRAWING)}`,
  problems: '#/problems',
  problem: `#/problems/${encodeURIComponent(TWO_SUM_DIR.slice('problems/'.length))}`,
  courses: '#/courses',
  course: `#/courses/${encodeURIComponent(COURSE_DIR.slice('courses/'.length))}`,
  lesson: `#/notes/${encode(LESSON_WITH_ACTIVITIES)}`,
  'course-reader': `#/courses/${encodeURIComponent(READER_DIR.slice('courses/'.length))}/${READER_LESSON}`,
  'course-reader-overview': `#/courses/${encodeURIComponent(READER_DIR.slice('courses/'.length))}`,
  review: '#/review',
  decks: '#/flashcards',
  'review-front': '#/review?comecar',
  'review-back': '#/review?comecar',
  'review-problem': '#/review?comecar',
  'review-summary': '#/review?comecar',
  'review-empty': '#/review',
  'review-none-today': '#/review',
  'home-study': '#/',
  profile: '#/perfil',
  'profile-banner': '#/perfil',
  'profile-broken': '#/perfil',
  'focus-running': `#/notes/${encode(CODE_NOTE)}`,
  'focus-paused': '#/',
  track: `#/tracks/${encode(TRACK.slice('tracks/'.length))}`,
  'code-run': `#/notes/${encode(CODE_NOTE)}`,
}

/** Buttons clicked once the screen is up, to show a later state. */
const CLICKS: Record<string, string> = { 'code-run': '.note-code-run' }

/** Keys pressed in the session once the screen is up, to show its later states. */
const KEYS: Record<string, string[]> = {
  'review-back': [' '],
  'review-summary': [' ', '3', ' ', '1', 'Escape'],
}

/** Panes as the device would remember them: each pane's route, and the notes' tab groups. */
const PANES: Record<string, { routes: string[]; tabs: Record<string, string[]>; max?: boolean }> = {
  'panes-2': {
    routes: [`#/notes/${encode(LONG_NOTE)}`, `#/notes/${encode(GRAPHS)}`],
    tabs: { p1: [LONG_NOTE, HEAPS], p2: [GRAPHS] },
  },
  'panes-3': {
    routes: [`#/notes/${encode(GRAPHS)}`, '#/tasks/hoje', '#/'],
    tabs: { p1: [GRAPHS, HEAPS] },
  },
  'panes-4': {
    routes: [
      `#/notes/${encode(LONG_NOTE)}`,
      '#/tasks/hoje',
      `#/notes/${encode(GRAPHS)}`,
      '#/notes?recentes',
    ],
    tabs: { p1: [LONG_NOTE], p3: [GRAPHS, HEAPS] },
  },
  'panes-max': {
    routes: [`#/notes/${encode(GRAPHS)}`, '#/tasks/hoje', '#/'],
    tabs: { p1: [GRAPHS] },
    max: true,
  },
  'lesson-beside': {
    routes: [`#/notes/${encode(LESSON_WITH_ACTIVITIES)}`, `#/notes/${encode(GRAPHS)}`],
    tabs: { p1: [LESSON_WITH_ACTIVITIES], p2: [GRAPHS] },
  },
  'drawing-note': {
    routes: [`#/notes/${encode(BFS_NOTE)}`, `#/desenhos/${encode(BFS_DRAWING)}`],
    tabs: { p1: [BFS_NOTE] },
  },
}

if (state !== 'first-run') {
  const vault = await createVault(fs)
  const vaultId = vault.info.vaultId
  if (state === 'corrupt') await fs.write('.studydom/vault.json', '{ not json')
  if (state === 'newer') {
    await fs.write(
      '.studydom/vault.json',
      JSON.stringify({ schemaVersion: 2, vaultId: 'x', createdAt: 'y' }),
    )
  }
  if (
    [
      'notes',
      'note',
      'conflict',
      'missing',
      'save-error',
      'tree',
      'trash',
      'file-image',
      'file-other',
      'index-error',
    ].includes(state)
  ) {
    await seedNotes(fs)
  }
  if (['tree', 'trash', 'file-image', 'file-other', 'index-error'].includes(state)) {
    await seedTree(fs)
  }
  if (state === 'trash') {
    await moveToTrash(fs, 'notes/Rascunho antigo.md', new Date(Date.now() - 3 * 3_600_000))
    await moveToTrash(fs, 'notes/arquivo morto', new Date(Date.now() - 26 * 3_600_000))
    await moveToTrash(fs, 'attachments/lista de exercícios.pdf', new Date(Date.now() - 120_000))
  }
  if (state === 'large' || state === 'indexing') {
    const { files } = syntheticVault(2000)
    for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  }
  if (state === 'indexing') indexFs = (base) => slowReads(base, 680)
  if (state === 'index-error' || state === 'tasks-error') indexFs = brokenListing
  if (['home-tasks', 'tasks-hoje', 'tasks-proximas', 'tasks-por-nota'].includes(state)) {
    await seedTasks(fs)
  }
  if (state === 'tasks-none') await seedNotesWithoutTasks(fs)
  const panes = PANES[state]
  if (panes !== undefined) {
    await seedNotes(fs)
    await seedTasks(fs)
    const ids = panes.routes.map((_, index) => `p${String(index + 1)}`)
    await memory.local.set(layoutKey(vaultId), {
      version: 1,
      panes: panes.routes.map((route, index) => ({ id: ids[index], route })),
      focused: 'p1',
      maximized: panes.max === true ? 'p1' : null,
      sizes: {},
      recent: ids,
    })
    await memory.local.set(`note-tabs:${vaultId}`, {
      groups: Object.fromEntries(
        Object.entries(panes.tabs).map(([id, tabs]) => [id, { tabs, active: tabs[0] }]),
      ),
      last: 'p1',
    })
    routes[state] = panes.routes[0] ?? '#/'
  }
  if (state.startsWith('drawing')) await seedDrawings(fs)
  if (state === 'drawing' || state === 'drawing-conflict') await seedNotes(fs)
  if (state === 'drawing-conflict') await leaveDrawingDraft(device, vaultId, fs)
  if (state === 'problems' || state === 'problem') await seedProblems(fs)
  if (['courses', 'course', 'lesson', 'lesson-beside'].includes(state)) await seedCourses(fs)
  if (state === 'course-reader' || state === 'course-reader-overview') {
    await seedCourses(fs)
    await seedCourseReader(fs)
  }
  if (state.startsWith('review') && state !== 'review-empty') await seedCards(fs)
  if (state === 'review' || state === 'review-problem') await seedDueProblem(fs)
  if (state === 'review-none-today') await seedReviewedYesterday(fs)
  if (state === 'home-study') {
    await seedCards(fs)
    await seedStudyLog(fs)
  }
  if (state === 'focus-running' || state === 'focus-paused') {
    await seedCodeNote(fs)
    await seedStudyLog(fs)
    await seedFocusSession(memory.local, vaultId, {
      paused: state === 'focus-paused',
      subject: CODE_NOTE,
    })
  }
  if (state === 'track') await seedTrack(fs)
  if (state === 'profile' || state === 'profile-banner' || state === 'profile-broken') {
    await seedCourses(fs)
    await seedProfileYear(fs)
    await seedProfileIdentity(fs)
  }
  if (state === 'profile-banner') await seedProfileBanner(fs, 'image')
  if (state === 'profile-broken') await seedProfileBanner(fs, 'broken')
  if (state === 'decks') await seedDeckSample(fs)
  if (state === 'full') {
    await seedNotes(fs)
    await seedTree(fs)
    await seedTasks(fs)
    await seedDrawings(fs)
    await seedProblems(fs)
    await seedCourses(fs)
    await seedTrack(fs)
    await seedCards(fs)
    if (new URL(location.href).searchParams.get('nav') === 'menubar') {
      await seedMenuBar(fs)
      await seedDeckSample(fs)
    }
    routes[state] = `#/notes/${encode(GRAPHS)}`
    const view = new URL(location.href).searchParams.get('tree')
    if (view === 'all') await memory.local.set('file-tree-view', 'all')
  }
  if (state === 'notes-personal' || state === 'notes-personal-note') {
    await seedNotes(fs)
    await seedTree(fs)
    await seedPersonalNotes(fs)
  }
  if (state === 'started') await memory.local.set('first-steps', 'pending')
  if (state === 'code-run') await seedCodeNote(fs)
  if (state === 'tasks-indexing') {
    await seedTasks(fs)
    indexFs = (base) => slowReads(base, 1)
  }
  if (state === 'conflict') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      GRAPHS,
      '# Grafos\n\nUm grafo é um conjunto de vértices ligados por arestas, com ou sem direção.\n\n## Representação\n\nLista de adjacência para grafos esparsos; matriz para densos.\n',
      'stale',
    )
  }
  if (state === 'missing') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      GONE,
      'Rever a prova de corretude do Dijkstra antes de sexta.\n\n- [ ] heaps\n- [ ] relaxamento\n',
      'stale',
    )
  }
  if (state === 'save-error') {
    await leaveDraft(
      device,
      vaultId,
      fs,
      HEAPS,
      'Um heap binário mantém o menor elemento na raiz.\n\n- inserir: `O(log n)`\n- remover o mínimo: `O(log n)`\n- construir a partir de uma lista: `O(n)`\n',
      'current',
    )
    platform = { ...memory, restoreVault: () => Promise.resolve(failingWritesTo(fs, HEAPS)) }
  }
}

const route = routes[state]
if (route !== undefined)
  history.replaceState(null, '', `${location.pathname}${location.search}${route}`)

const theme = new URL(location.href).searchParams.get('theme')
if (theme !== null) await platform.local.set(THEME_KEY, theme)
const nav = new URL(location.href).searchParams.get('nav')
if (nav === 'menubar' || nav === 'sidebar') await platform.local.set(NAV_MODE_KEY, nav)

const container = document.getElementById('root')
if (container === null) throw new Error('Missing #root')
startModules()
const props = await bootstrap(platform, {
  createIndex: (vault) =>
    createIndex(indexFs(vault.fs), vault.info.vaultId, createMemoryIndexCache()),
})
createRoot(container).render(
  <StrictMode>
    <App {...props} />
  </StrictMode>,
)

const click = CLICKS[state]
if (click !== undefined) {
  setTimeout(() => {
    for (const button of document.querySelectorAll<HTMLElement>(click)) button.click()
  }, 3000)
}

const keys = KEYS[state] ?? []
if (keys.length > 0) {
  const press = (index: number) => {
    const key = keys[index]
    if (key === undefined) return
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    setTimeout(() => {
      press(index + 1)
    }, 600)
  }
  setTimeout(() => {
    press(0)
  }, 2500)
}
