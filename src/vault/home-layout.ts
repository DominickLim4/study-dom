import type { VaultFS } from '@/platform/types'
import {
  SettingsUnreadableError,
  readSettingsFile,
  sectionOf,
  updateSettingsFile,
  type JsonObject,
} from './settings'

// How Início is arranged: which of its blocks show and in what order. It lives in the vault's
// shared settings (`.studydom/settings.json`, key `home.blocks`), so it follows the vault to every
// device, with the settings file's discipline (conditional writes reapplied over a concurrent
// change, other keys kept, an unreadable file never written over).
//
// "home": { "blocks": [{ "id": "today" }, { "id": "retention", "hidden": true }, …] }
//
// The ids are the app's (see the home feature); this module does not know them. An entry whose id
// the app does not know (a later version's block) is kept in its place when the list is written,
// and is not shown; a block of the app the list does not name shows at its default place.

export interface HomeBlockEntry {
  id: string
  /** Absent: shown. */
  hidden?: boolean
}

/** A block as Início shows it. */
export interface ArrangedBlock {
  id: string
  hidden: boolean
}

const KEY = 'home'
const BLOCKS = 'blocks'
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/u
/**
 * Entries read from the list for the screen; a longer list is someone else's, not worth reading
 * further. Writing keeps the whole list (the settings file is bounded by its size).
 */
const MAX_ENTRIES = 100

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The entry as read: null when it is not an object with a block id. */
function entryOf(value: unknown): HomeBlockEntry | null {
  if (!isObject(value)) return null
  const id = value['id']
  if (typeof id !== 'string' || !BLOCK_ID.test(id)) return null
  return value['hidden'] === true ? { id, hidden: true } : { id }
}

/** The whole raw list in the file; null when the key is absent or not a list. */
function rawBlocks(file: JsonObject): unknown[] | null {
  const blocks = sectionOf(file, KEY)[BLOCKS]
  return Array.isArray(blocks) ? (blocks as unknown[]) : null
}

/** The blocks chosen in a settings file (its first MAX_ENTRIES entries); null when it holds no choice. */
export function homeBlocksOf(file: JsonObject): HomeBlockEntry[] | null {
  const raw = rawBlocks(file)
  return raw === null ? null : raw.slice(0, MAX_ENTRIES).flatMap((value) => entryOf(value) ?? [])
}

/** The arrangement in the vault's settings (null: none chosen). Storage errors are passed on. */
export async function readHomeLayout(
  fs: VaultFS,
): Promise<{ blocks: HomeBlockEntry[] | null; unreadable: boolean }> {
  const { file, unreadable } = await readSettingsFile(fs)
  return { blocks: homeBlocksOf(file), unreadable }
}

/**
 * The blocks to show, in order: those of `stored` the app knows (`defaults`, in the app's default
 * order), each once, as chosen; then every block of the app the list does not name, put right
 * after the block that comes before it by default (at the top when none does).
 */
export function arrangeHomeBlocks(
  stored: readonly HomeBlockEntry[] | null,
  defaults: readonly string[],
): ArrangedBlock[] {
  const known = new Set(defaults)
  const arranged: ArrangedBlock[] = []
  for (const entry of stored ?? []) {
    if (!known.has(entry.id) || arranged.some((block) => block.id === entry.id)) continue
    arranged.push({ id: entry.id, hidden: entry.hidden === true })
  }
  defaults.forEach((id, at) => {
    if (arranged.some((block) => block.id === id)) return
    let after = -1
    for (let before = at - 1; before >= 0 && after === -1; before--) {
      after = arranged.findIndex((block) => block.id === defaults[before])
    }
    arranged.splice(after + 1, 0, { id, hidden: false })
  })
  return arranged
}

/**
 * Writes the blocks as shown, in order (`blocks`: every block the app knows). Every entry of the
 * list is kept, however long (only reading for the screen stops at MAX_ENTRIES). The entries the
 * file holds for blocks not in `blocks` (a later version's, or not an entry at all) stay in their
 * places; the others take, in order, the places blocks held before, then come at the end. Each
 * entry keeps what it holds besides `id` and `hidden`. Nothing is written when nothing changes.
 * An id that is not one is RangeError before anything is read; an unreadable file is never written
 * over (SettingsUnreadableError). Returns the entries for `blocks` as written.
 */
export async function writeHomeBlocks(
  fs: VaultFS,
  blocks: readonly HomeBlockEntry[],
): Promise<HomeBlockEntry[]> {
  const wanted: HomeBlockEntry[] = []
  for (const block of blocks) {
    if (!BLOCK_ID.test(block.id)) throw new RangeError(`"${block.id}" is not a block id`)
    if (wanted.some((entry) => entry.id === block.id)) continue
    wanted.push(block.hidden === true ? { id: block.id, hidden: true } : { id: block.id })
  }
  const ids = new Set(wanted.map((entry) => entry.id))
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new SettingsUnreadableError()
    const before = rawBlocks(file) ?? []
    const objects = new Map<string, JsonObject>()
    for (const value of before) {
      const entry = entryOf(value)
      if (entry !== null && isObject(value) && !objects.has(entry.id)) objects.set(entry.id, value)
    }
    const queue = [...wanted]
    const written = (entry: HomeBlockEntry): JsonObject => {
      // What else the entry holds is kept; 'hidden' is written anew.
      const rest = Object.fromEntries(
        Object.entries(objects.get(entry.id) ?? {}).filter(([key]) => key !== 'hidden'),
      )
      return entry.hidden === true
        ? { ...rest, id: entry.id, hidden: true }
        : { ...rest, id: entry.id }
    }
    const next: unknown[] = []
    for (const value of before) {
      const id = entryOf(value)?.id
      if (id === undefined || !ids.has(id)) {
        next.push(value)
        continue
      }
      const entry = queue.shift()
      if (entry !== undefined) next.push(written(entry))
    }
    for (const entry of queue) next.push(written(entry))
    if (JSON.stringify(next) === JSON.stringify(before) && rawBlocks(file) !== null) {
      return { next: null, result: wanted }
    }
    return { next: { ...file, [KEY]: { ...sectionOf(file, KEY), [BLOCKS]: next } }, result: wanted }
  })
}
