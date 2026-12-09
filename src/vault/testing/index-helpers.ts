import type { VaultFS, VaultPath } from '@/platform/types'
import type {
  CatalogIndex,
  CourseIndex,
  DeckIndex,
  ProblemIndex,
  ProfileIndex,
  ActivityIndex,
  QuestionIndex,
  ReviewIndex,
  TaskIndex,
  TrackIndex,
  VaultIndex,
} from '@/vault/indexer/types'

/** A handle to the same vault that records every file whose content is read. */
export function countReads(fs: VaultFS): { fs: VaultFS; reads: VaultPath[] } {
  const reads: VaultPath[] = []
  return {
    reads,
    fs: {
      list: (dir, opts) => fs.list(dir, opts),
      stat: (path) => fs.stat(path),
      readText: (path) => {
        reads.push(path)
        return fs.readText(path)
      },
      readBytes: (path) => {
        reads.push(path)
        return fs.readBytes(path)
      },
      write: (path, data, opts) => fs.write(path, data, opts),
      rename: (from, to) => fs.rename(from, to),
      remove: (path) => fs.remove(path),
      watch: (onChange) => fs.watch(onChange),
    },
  }
}

/** A handle that refuses every mutation and records the attempts. */
export function readOnly(fs: VaultFS): { fs: VaultFS; attempts: string[] } {
  const attempts: string[] = []
  const refuse = (what: string): Promise<never> => {
    attempts.push(what)
    return Promise.reject(new Error(`the index tried to ${what}`))
  }
  return {
    attempts,
    fs: {
      list: (dir, opts) => fs.list(dir, opts),
      stat: (path) => fs.stat(path),
      readText: (path) => fs.readText(path),
      readBytes: (path) => fs.readBytes(path),
      write: (path) => refuse(`write ${path}`),
      rename: (from, to) => refuse(`rename ${from} to ${to}`),
      remove: (path) => refuse(`remove ${path}`),
      watch: (onChange) => fs.watch(onChange),
    },
  }
}

const QUERIES = ['grafos', 'arvore', 'revisao', 'busca larg', 'fila', 'heap', 'estudo', 'x']

/**
 * Everything an index answers, in a form two indexes of the same vault can be compared by:
 * tree, notes, the backlinks of every file and a fixed set of searches (score rounded, ties by
 * path, since an index updated in place may sum floating point in another order).
 */
export async function indexSnapshot(index: VaultIndex, queries: string[] = QUERIES) {
  const tree = await index.tree()
  const notes = await index.notes()
  const backlinks: Record<VaultPath, unknown> = {}
  const resolutions: Record<VaultPath, unknown> = {}
  for (const entry of tree) {
    if (entry.kind !== 'file') continue
    backlinks[entry.path] = await index.backlinks(entry.path)
  }
  for (const note of notes) {
    for (const link of note.links) {
      resolutions[`${note.path} -> ${link.target}`] = await index.resolveLink(
        link.target,
        note.path,
      )
    }
  }
  const searches: Record<string, unknown> = {}
  for (const query of queries) {
    const hits = await index.search(query, 200)
    searches[query] = hits
      .map((hit) => ({ ...hit, score: Math.round(hit.score * 1e6) / 1e6 }))
      .sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }
  return { tree, notes, backlinks, resolutions, searches }
}

/** A fixed moment and zone for the review queue in snapshots. */
export const SNAPSHOT_NOW = '2026-12-03T12:00:00.000Z'

/**
 * indexSnapshot plus the lean note list, the catalog, every task, problem, course and track, and
 * the review queue and the study activity at SNAPSHOT_NOW.
 */
export async function fullSnapshot(
  index: VaultIndex &
    CatalogIndex &
    TaskIndex &
    ProblemIndex &
    CourseIndex &
    ReviewIndex &
    TrackIndex &
    ActivityIndex &
    DeckIndex &
    ProfileIndex &
    QuestionIndex,
  queries: string[] = QUERIES,
) {
  const decks = await index.decks(SNAPSHOT_NOW, 'UTC')
  return {
    ...(await indexSnapshot(index, queries)),
    noteList: await index.noteList(),
    catalog: await index.catalog(),
    tasks: await index.tasks(),
    problems: await index.problems(),
    courses: await index.courses(),
    reviews: await index.reviewQueue(SNAPSHOT_NOW, 'UTC'),
    tracks: await index.tracks(),
    activity: await index.activity(SNAPSHOT_NOW, 'UTC'),
    decks,
    deckDetails: await Promise.all(
      decks.decks.map((deck) => index.deck(deck.dir, SNAPSHOT_NOW, 'UTC')),
    ),
    profile: await index.profile(SNAPSHOT_NOW, 'UTC'),
    history: await index.profileHistory(null, 200, 'UTC'),
    questions: await index.questions(),
  }
}
