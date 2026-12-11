import type { TypedNote, TypedNotes } from '@/kernel'
import type { VaultFS } from '@/platform/types'
import { frontmatterKeyValue, pathKey, type VaultIndex } from '@/vault'

// The titles of the blog's posts, for the notes' headers and tabs (the slot of typed notes): the
// catalog of the open vault, which the provider starts, behind one store that stays in the module's
// definition and answers nothing while no vault is open. Light: the first load carries it.

/** How long to wait after a change of the index before reading it again (changes come in runs). */
const REFRESH_DELAY_MS = 120

/** The blog's folder and settings note, written out: the vault's blog reader parses YAML. */
const BLOG_PREFIX = 'blog/'
const BLOG_SETTINGS = pathKey('blog/blog.md')

/**
 * The titles of the blog's posts (notes in blog/ with `type: post`), for the notes' headers and
 * tabs and for the post bar: read from the files themselves, line by line (no YAML library in the
 * first load), again whenever the index reports a change under blog/.
 */
export function createPostCatalog(source: {
  fs: () => VaultFS
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
}): TypedNotes & { start(): () => void } {
  let notes = new Map<string, TypedNote>()
  let version = 0
  let generation = 0
  let index: VaultIndex | null = null
  let stopIndex: () => void = () => undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false
  const listeners = new Set<() => void>()

  const read = async () => {
    const mine = ++generation
    const current = index
    if (current === null) return
    try {
      const tree = await current.tree()
      const fs = source.fs()
      const posts = tree.filter(
        (entry) =>
          entry.kind === 'file' &&
          pathKey(entry.path).startsWith(BLOG_PREFIX) &&
          pathKey(entry.path).endsWith('.md') &&
          pathKey(entry.path) !== BLOG_SETTINGS,
      )
      const next = new Map<string, TypedNote>()
      await Promise.all(
        posts.map(async (entry) => {
          const text = await fs.readText(entry.path).then(
            (read) => read.text,
            () => null,
          )
          if (text === null || frontmatterKeyValue(text, 'type') !== 'post') return
          const written = frontmatterKeyValue(text, 'title')?.trim() ?? ''
          const title =
            written === ''
              ? entry.path.slice(entry.path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
              : written
          const key = pathKey(entry.path)
          const previous = notes.get(key)
          next.set(key, previous?.title === title ? previous : { type: 'post', title })
        }),
      )
      if (mine !== generation || !running) return
      notes = next
      version++
      for (const listener of [...listeners]) listener()
    } catch {
      // The index failed or was replaced; the next index or change reads again.
    }
  }

  const schedule = () => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void read()
    }, REFRESH_DELAY_MS)
  }

  const attach = () => {
    const next = source.index()
    if (next === index) return
    stopIndex()
    index = next
    stopIndex =
      next === null
        ? () => undefined
        : next.subscribe((event) => {
            if (
              event.changed.some((path) => path === '' || pathKey(path).startsWith(BLOG_PREFIX))
            ) {
              schedule()
            }
          })
    void read()
  }

  return {
    get: (path) => notes.get(pathKey(path)) ?? null,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start() {
      running = true
      const stopSource = source.subscribeIndex(attach)
      attach()
      return () => {
        running = false
        generation++
        if (timer !== null) clearTimeout(timer)
        timer = null
        stopSource()
        stopIndex()
        stopIndex = () => undefined
        index = null
      }
    },
  }
}

/** The titles the notes are given: the catalog of the vault open now, or none. */
export interface PostTitles extends TypedNotes {
  /** Answers from `catalog` until the returned function is called; then nothing again. */
  attach(catalog: TypedNotes): () => void
}

export function createPostTitles(): PostTitles {
  let current: TypedNotes | null = null
  let stopCurrent: () => void = () => undefined
  let version = 0
  const listeners = new Set<() => void>()
  const changed = () => {
    version++
    for (const listener of [...listeners]) listener()
  }
  return {
    get: (path) => current?.get(path) ?? null,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    attach(catalog) {
      stopCurrent()
      current = catalog
      stopCurrent = catalog.subscribe(changed)
      changed()
      return () => {
        if (current !== catalog) return
        stopCurrent()
        stopCurrent = () => undefined
        current = null
        changed()
      }
    },
  }
}

/** The one store of the module's definition. */
export const postTitles = createPostTitles()
