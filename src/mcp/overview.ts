import { categoryKey, formatCourseCategory } from '@/vault/course-category'
import { readRoadmapCategories, roadmapCategoryKey } from '@/vault/roadmap-categories'
import type { ToolOutput } from './output'
import type { OpenedVault } from './vault'

function unique(names: readonly string[], key: (name: string) => string): string[] {
  const seen = new Set<string>()
  return names.filter((name) => {
    const k = key(name)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export async function vaultOverview(vault: OpenedVault): Promise<ToolOutput> {
  const index = vault.index()
  const [notes, catalog, courses, tracks, problems] = await Promise.all([
    index.noteList(),
    index.catalog(),
    index.courses(),
    index.tracks(),
    index.problems(),
  ])
  const typed = new Set(catalog.map((entry) => entry.path))
  const plain = notes.filter((note) => !typed.has(note.path) && !note.path.startsWith('courses/'))
  const lessons = courses.reduce((sum, course) => sum + course.lessons.length, 0)
  const pending = courses.reduce(
    (sum, course) => sum + course.lessons.filter((lesson) => lesson.path === null).length,
    0,
  )
  const courseCategories = unique(
    courses.flatMap((course) =>
      course.category === undefined ? [] : [formatCourseCategory(course.category)],
    ),
    (name) => categoryKey(name.split('/')),
  )
  const listed = await readRoadmapCategories(vault.fs)
  const roadmapCategories = unique(
    [
      ...listed.names,
      ...tracks.flatMap((track) => (track.category === undefined ? [] : [track.category])),
    ],
    roadmapCategoryKey,
  )
  const list = (names: string[]) => (names.length === 0 ? '(nenhuma)' : names.join(', '))
  return {
    text: [
      `Cofre: ${vault.folder}`,
      `Notas: ${String(plain.length)}`,
      `Cursos: ${String(courses.length)} (${String(lessons)} aulas, ${String(pending)} pendentes)`,
      `Roadmaps: ${String(tracks.length)}`,
      `Problemas: ${String(problems.length)}`,
      `Categorias de curso: ${list(courseCategories)}`,
      `Categorias de roadmap: ${list(roadmapCategories)}`,
      '',
      'Antes de criar um roadmap ou um curso, leia format_guide.',
    ].join('\n'),
  }
}
