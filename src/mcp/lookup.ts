import type { VaultPath } from '@/platform/types'
import {
  foldText,
  matchTitles,
  type IndexedCourse,
  type IndexedTrack,
  type VaultIndex,
} from '@/vault'
import { basename, dirname, normalizePath, pathKey } from '@/vault/paths'
import { ToolInputError } from './errors'

// Finding what the model names: a course, a roadmap or any item of the vault, by its
// vault-relative path or by its exact title (case and accents ignored). Names that match nothing
// come back with the closest titles, so the model can correct itself; names that match several
// come back with their paths.

export type ItemKind = 'note' | 'lesson' | 'course' | 'problem' | 'roadmap' | 'deck' | 'reading'

/** Something of the vault a roadmap block can point to. */
export interface VaultItem {
  kind: ItemKind
  /** Its file: a note, a lesson, a course.md, a problem.md, a deck.md, a roadmap. */
  path: VaultPath
  title: string
}

const KIND_NAMES: Record<ItemKind, string> = {
  note: 'nota',
  lesson: 'aula',
  course: 'curso',
  problem: 'problema',
  roadmap: 'roadmap',
  deck: 'baralho',
  reading: 'leitura',
}

export function kindName(kind: ItemKind): string {
  return KIND_NAMES[kind]
}

export function titleKey(title: string): string {
  return foldText(title.replace(/\s+/gu, ' ').trim())
}

/** A path the model gave, checked: vault-relative, no hidden or app folder. Null: not a path. */
export function vaultPathOf(input: string): VaultPath | null {
  let path: VaultPath
  try {
    path = normalizePath(input.trim())
  } catch {
    return null
  }
  if (path === '' || path.split('/').some((name) => name.startsWith('.'))) return null
  return path
}

function looksLikePath(input: string): boolean {
  return input.includes('/') || /\.md$/iu.test(input)
}

/** Every item of the vault a roadmap can link to, from the index (nothing is read). */
export async function vaultItems(index: VaultIndex): Promise<VaultItem[]> {
  const items: VaultItem[] = []
  const typed = new Set<string>()
  for (const entry of await index.catalog()) {
    if (typed.has(pathKey(entry.path))) continue
    typed.add(pathKey(entry.path))
    items.push({ kind: entry.kind, path: entry.path, title: entry.title })
  }
  for (const note of await index.noteList()) {
    if (typed.has(pathKey(note.path)) || !/\.md$/iu.test(note.path)) continue
    items.push({ kind: 'note', path: note.path, title: note.title })
  }
  return items
}

function suggestions(query: string, items: readonly { path: VaultPath; title: string }[]): string {
  const close = matchTitles(query, items, 5)
  return close.length === 0
    ? ''
    : ` Títulos parecidos: ${close.map((match) => `"${match.title}" (${match.path})`).join('; ')}.`
}

function ambiguous(what: string, query: string, paths: VaultPath[]): ToolInputError {
  return new ToolInputError(
    `Há mais de um ${what} com o título "${query}": ${paths.slice(0, 10).join(', ')}. Indique o caminho em vez do título.`,
  )
}

/** The item a reference names, by path or by exact title; ToolInputError when there is none. */
export function findItem(
  items: readonly VaultItem[],
  ref: { path?: string | undefined; title?: string | undefined },
): VaultItem {
  if (ref.path !== undefined) {
    const path = vaultPathOf(ref.path)
    if (path === null) {
      throw new ToolInputError(
        `"${ref.path}" não é um caminho do cofre: use o caminho relativo ao cofre, com "/", como list_courses e list_roadmaps mostram (ex.: "notes/Heap.md").`,
      )
    }
    const key = pathKey(path)
    const found =
      items.find((item) => pathKey(item.path) === key) ??
      items.find((item) => pathKey(item.path) === `${key}.md`) ??
      // A course, problem or deck by its folder.
      items.find(
        (item) =>
          (item.kind === 'course' || item.kind === 'problem' || item.kind === 'deck') &&
          pathKey(dirname(item.path)) === key,
      )
    if (found === undefined) {
      throw new ToolInputError(
        `Nada no cofre em "${path}".${suggestions(basename(path).replace(/\.md$/iu, ''), items)}`,
      )
    }
    return found
  }
  const query = ref.title ?? ''
  const key = titleKey(query)
  const matches = items.filter((item) => titleKey(item.title) === key)
  const [first] = matches
  if (first === undefined) {
    throw new ToolInputError(
      `Nenhum item do cofre tem o título "${query}".${suggestions(query, items)} Sem um item certo, deixe a referência de fora ou use um recurso externo.`,
    )
  }
  if (matches.length > 1)
    throw ambiguous(
      'item',
      query,
      matches.map((item) => item.path),
    )
  return first
}

/**
 * The link a roadmap writes to reach `item`, by the app's rule for tracks (linkTargetFor in
 * src/features/tracks/picker.ts, which this server may not import): a note or lesson by its name
 * when that name leads to it, else by its path; a problem or course by its folder's name when no
 * note takes that name and no other problem or course has it, else by the folder's path.
 */
export async function linkTargetOf(
  item: VaultItem,
  items: readonly VaultItem[],
  resolve: (target: string) => Promise<VaultPath | null>,
): Promise<string> {
  const withoutMd = (path: string) => path.replace(/\.md$/iu, '')
  if (item.kind === 'problem' || item.kind === 'course') {
    const dir = dirname(item.path)
    const name = basename(dir)
    const sameName = items.some(
      (other) =>
        (other.kind === 'problem' || other.kind === 'course') &&
        other.path !== item.path &&
        pathKey(basename(dirname(other.path))) === pathKey(name),
    )
    if (!sameName && (await resolve(name)) === null) return name
    return dir
  }
  const name = withoutMd(basename(item.path))
  const resolved = await resolve(name)
  return resolved !== null && pathKey(resolved) === pathKey(item.path) ? name : withoutMd(item.path)
}

/** The course the model names: its folder, its course.md or its exact title. */
export async function findCourse(index: VaultIndex, query: string): Promise<IndexedCourse> {
  const courses = await index.courses()
  if (looksLikePath(query)) {
    const path = vaultPathOf(query)
    const key = path === null ? null : pathKey(path)
    const found = courses.find(
      (course) => pathKey(course.dir) === key || pathKey(course.path) === key,
    )
    if (found !== undefined) return found
  } else {
    const matches = courses.filter((course) => titleKey(course.title) === titleKey(query))
    const [first] = matches
    if (first !== undefined && matches.length === 1) return first
    if (matches.length > 1)
      throw ambiguous(
        'curso',
        query,
        matches.map((course) => course.dir),
      )
  }
  const listed = courses.map((course) => ({ path: course.dir, title: course.title }))
  throw new ToolInputError(
    `Não encontrei o curso "${query}".${suggestions(query, listed)} Use list_courses para ver os cursos e seus caminhos.`,
  )
}

/** The roadmap the model names: its path in tracks/ or its exact title. */
export async function findRoadmap(index: VaultIndex, query: string): Promise<IndexedTrack> {
  const tracks = await index.tracks()
  if (looksLikePath(query)) {
    const path = vaultPathOf(query)
    const key = path === null ? null : pathKey(path)
    const found = tracks.find(
      (track) => pathKey(track.path) === key || pathKey(track.path) === `${key ?? ''}.md`,
    )
    if (found !== undefined) return found
  } else {
    const matches = tracks.filter((track) => titleKey(track.title) === titleKey(query))
    const [first] = matches
    if (first !== undefined && matches.length === 1) return first
    if (matches.length > 1)
      throw ambiguous(
        'roadmap',
        query,
        matches.map((track) => track.path),
      )
  }
  const listed = tracks.map((track) => ({ path: track.path, title: track.title }))
  throw new ToolInputError(
    `Não encontrei o roadmap "${query}".${suggestions(query, listed)} Use list_roadmaps para ver os roadmaps e seus caminhos.`,
  )
}
