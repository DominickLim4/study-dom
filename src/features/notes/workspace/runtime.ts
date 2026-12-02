import type { LocalStore, VaultFS, VaultPath } from '@/platform/types'
import { addAttachment } from '@/vault'
import type { EmbedPreviews, FencedBlockRenderers } from '@/features/notes/editor/context'
import type { NoteAccessories, TypedNotes } from '@/features/notes/slots'
import { FIXED_DEFAULT_FACES, type DefaultFaces } from '@/features/notes/faces'
import { LinkDirectory } from './link-directory'
import { createNotesWorkspace, type NotesWorkspace, type NotesWorkspaceOptions } from './workspace'

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

export interface ImageLoader {
  /** An object URL for the file at `path`; each call must be paired with one `release`. */
  acquire(path: VaultPath): Promise<string>
  release(path: VaultPath): void
  dispose(): void
}

/** Object URLs for vault images, shared between views and revoked when none shows them. */
export function createImageLoader(fs: VaultFS): ImageLoader {
  const entries = new Map<VaultPath, { count: number; url: Promise<string> }>()
  const revoke = (url: Promise<string>) => {
    url.then(
      (value) => {
        URL.revokeObjectURL(value)
      },
      () => undefined,
    )
  }
  return {
    acquire(path) {
      let entry = entries.get(path)
      if (entry === undefined) {
        const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
        const url = fs.readBytes(path).then(({ bytes }) =>
          URL.createObjectURL(
            new Blob([bytes as Uint8Array<ArrayBuffer>], {
              type: IMAGE_TYPES[extension] ?? 'application/octet-stream',
            }),
          ),
        )
        entry = { count: 0, url }
        entries.set(path, entry)
        // A file that could not be read is tried again by the next view that asks.
        url.catch(() => {
          if (entries.get(path)?.url === url) entries.delete(path)
        })
      }
      entry.count++
      return entry.url
    },
    release(path) {
      const entry = entries.get(path)
      if (entry === undefined) return
      entry.count--
      if (entry.count > 0) return
      entries.delete(path)
      revoke(entry.url)
    },
    dispose() {
      for (const entry of entries.values()) revoke(entry.url)
      entries.clear()
    },
  }
}

/** A name for a pasted image that came without one (a screenshot is often just 'image.png'). */
export function attachmentName(file: File, now: Date): string {
  const extension = file.type.startsWith('image/') ? file.type.slice(6).replace('jpeg', 'jpg') : ''
  const named = file.name.trim()
  if (named !== '' && named.toLowerCase() !== `image.${extension}`) return named
  const pad = (value: number) => String(value).padStart(2, '0') // a date and a time; taste-skill-ignore
  const stamp = `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `Imagem ${stamp}${extension === '' ? '' : `.${extension.replace('svg+xml', 'svg')}`}`
}

const PANELS_KEY = 'note-panels'
export const BACKLINKS_WIDTH = { initial: 300, min: 240, max: 480 } as const

export interface PanelsState {
  backlinksOpen: boolean
  /** In pixels. */
  backlinksWidth: number
}

/** The side panels of the notes area (backlinks): open or not, and how wide; kept on the device. */
export interface NotesPanels {
  getSnapshot: () => PanelsState
  subscribe: (listener: () => void) => () => void
  setBacklinksOpen: (open: boolean) => void
  toggleBacklinks: () => void
  setBacklinksWidth: (width: number) => void
}

function clampWidth(width: number): number {
  return Math.round(Math.min(BACKLINKS_WIDTH.max, Math.max(BACKLINKS_WIDTH.min, width)))
}

export function createNotesPanels(local: LocalStore): NotesPanels {
  let state: PanelsState = { backlinksOpen: true, backlinksWidth: BACKLINKS_WIDTH.initial }
  let touched = false
  const listeners = new Set<() => void>()
  const update = (patch: Partial<PanelsState>) => {
    const next = { ...state, ...patch }
    if (next.backlinksOpen === state.backlinksOpen && next.backlinksWidth === state.backlinksWidth)
      return
    touched = true
    state = next
    for (const listener of [...listeners]) listener()
    local.set(PANELS_KEY, state).catch(() => undefined)
  }
  local.get<Partial<PanelsState>>(PANELS_KEY).then(
    (stored) => {
      // A change made before the device answered wins over what it remembered.
      if (touched || stored === undefined) return
      state = {
        backlinksOpen:
          typeof stored.backlinksOpen === 'boolean' ? stored.backlinksOpen : state.backlinksOpen,
        backlinksWidth:
          typeof stored.backlinksWidth === 'number' && Number.isFinite(stored.backlinksWidth)
            ? clampWidth(stored.backlinksWidth)
            : state.backlinksWidth,
      }
      for (const listener of [...listeners]) listener()
    },
    () => undefined,
  )
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setBacklinksOpen: (open) => {
      update({ backlinksOpen: open })
    },
    toggleBacklinks: () => {
      update({ backlinksOpen: !state.backlinksOpen })
    },
    setBacklinksWidth: (width) => {
      update({ backlinksWidth: clampWidth(width) })
    },
  }
}

export interface FocusRequest {
  taskLine: number | null
}

/** Everything the notes area keeps for one open vault, made when it is first needed. */
export interface NotesRuntime {
  vaultId: string
  fs: VaultFS
  /** Device state: tabs, panels. */
  local: LocalStore
  panels: NotesPanels
  workspace: NotesWorkspace
  links: LinkDirectory
  images: ImageLoader
  storeAttachment(file: File): Promise<VaultPath>
  /**
   * The next time `path` is shown, its editor takes the keyboard focus (a note just created), on
   * the task written at `taskLine` of the body when given (a task opened from a list).
   */
  requestFocus(path: VaultPath, taskLine?: number): void
  /** The request, once, for a note whose focus was requested; null otherwise. */
  takeFocus(path: VaultPath): FocusRequest | null
  /** Where each note's pane was scrolled, kept while the page lives. */
  scroll: Map<VaultPath, number>
  /** Closes a tab the way its close button does (asking before dropping unsaved text). */
  requestClose(path: VaultPath): void
  /**
   * Set by each view of the notes area while it is shown: it closes the tabs of its group
   * (requestClose). Returns the function that unsets it.
   */
  setCloseHandler(group: string, handler: (path: VaultPath) => void): () => void
  canClose(path: VaultPath): boolean
  /** Previews the app draws for embeds the notes do not draw (drawings); null without them. */
  embeds: EmbedPreviews | null
  /** Creates an empty drawing, for the / menu; null when the app offers none. */
  createDrawing: (() => Promise<VaultPath>) | null
  /** Components the app draws fenced blocks of some languages with; null without any. */
  blocks: FencedBlockRenderers | null
  /** Titles of typed notes, from the app; null without them (every note shows its file name). */
  types: TypedNotes | null
  /** Components the app shows with notes of a type; empty without any. */
  accessories: NoteAccessories
  /** The faces of notes that pick none, on this device. */
  defaultFaces: DefaultFaces
  dispose(): void
}

/** What the app hands the notes area besides the workspace's needs. */
export interface NotesRuntimeOptions extends NotesWorkspaceOptions {
  embeds?: EmbedPreviews
  createDrawing?: () => Promise<VaultPath>
  blocks?: FencedBlockRenderers
  types?: TypedNotes
  accessories?: NoteAccessories
  defaultFaces?: DefaultFaces
}

export function createNotesRuntime(options: NotesRuntimeOptions): NotesRuntime {
  const workspace = createNotesWorkspace(options)
  const links = new LinkDirectory({
    index: options.index,
    subscribeIndex: options.subscribeIndex,
  })
  const images = createImageLoader(options.fs)
  const now = options.now ?? (() => new Date())
  let focusNext: { path: VaultPath; taskLine: number | null } | null = null
  const closeHandlers = new Map<string, (path: VaultPath) => void>()
  const handlerFor = (path: VaultPath) => {
    const group = workspace.groupOf(path)
    return group === null ? undefined : closeHandlers.get(group)
  }
  return {
    vaultId: options.vaultId,
    fs: options.fs,
    local: options.local,
    panels: createNotesPanels(options.local),
    workspace,
    links,
    images,
    scroll: new Map(),
    requestFocus(path, taskLine) {
      focusNext = { path, taskLine: taskLine ?? null }
    },
    takeFocus(path) {
      if (focusNext?.path !== path) return null
      const request = { taskLine: focusNext.taskLine }
      focusNext = null
      return request
    },
    requestClose(path) {
      handlerFor(path)?.(path)
    },
    setCloseHandler(group, handler) {
      closeHandlers.set(group, handler)
      return () => {
        if (closeHandlers.get(group) === handler) closeHandlers.delete(group)
      }
    },
    canClose: (path) => handlerFor(path) !== undefined,
    embeds: options.embeds ?? null,
    createDrawing: options.createDrawing ?? null,
    blocks: options.blocks ?? null,
    types: options.types ?? null,
    accessories: options.accessories ?? {},
    defaultFaces: options.defaultFaces ?? FIXED_DEFAULT_FACES,
    async storeAttachment(file) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      return addAttachment(options.fs, bytes, attachmentName(file, now()))
    },
    dispose() {
      workspace.dispose()
      links.dispose()
      images.dispose()
    },
  }
}
