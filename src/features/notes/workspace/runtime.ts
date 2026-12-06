import type { LocalStore, VaultFS, VaultPath } from '@/platform/types'
import { createSharedImageUrls } from '@/session/image-urls'
import { addAttachment } from '@/vault'
import type { EmbedPreviews, FencedBlockRenderers } from '@/features/notes/editor/context'
import type { RevealTarget } from '@/features/notes/editor/reveal-position'
import type { NoteAccessories, TypedNotes } from '@/features/notes/slots'
import { FIXED_DEFAULT_FACES, type DefaultFaces } from '@/features/notes/faces'
import { createExplainDrafts, type ExplainDrafts } from '@/features/notes/explain/drafts'
import {
  keepExplanation,
  type KeepOutcome,
  type StudiedRecord,
} from '@/features/notes/explain/keep'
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
  /** A URL for the image at `path`; each call must be paired with one `release`. */
  acquire(path: VaultPath): Promise<string>
  release(path: VaultPath): void
  dispose(): void
}

/**
 * URLs for vault images (see imageUrl: an SVG never gets a URL of the app's origin), shared
 * between views and let go of when none shows them.
 */
export function createImageLoader(fs: VaultFS): ImageLoader {
  return createSharedImageUrls(async (path) => {
    const { bytes } = await fs.readBytes(path)
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    return { bytes, type: IMAGE_TYPES[extension] ?? 'application/octet-stream' }
  })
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
  /** A link or a card block to show (a finding of the vault's health); null for none. */
  reveal: RevealTarget | null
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
  /** Like requestFocus, on a link or a card block of the note (see RevealTarget). */
  requestReveal(path: VaultPath, target: RevealTarget): void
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
  /** "Explicar de memória": the drafts kept on this device. */
  explainDrafts: ExplainDrafts
  /** "Guardar": appends the explanation to today's daily note, then records the note as studied. */
  keepExplanation(path: VaultPath, text: string): Promise<KeepOutcome>
  /** Opens "Explicar de memória" on the note at `path` where it is shown (the palette's command). */
  requestExplain(path: VaultPath): void
  /** True, once, when an explanation of `path` was requested. */
  takeExplain(path: VaultPath): boolean
  subscribeExplain(listener: () => void): () => void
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
  /** Saves what any editor holds of a path (the session's pending writes); all open notes without it. */
  flushPending?: (path: VaultPath) => Promise<boolean>
  /** Records `studied {note}` through the device's outbox; without it nothing is recorded. */
  recordStudied?: (noteId: string) => Promise<StudiedRecord>
}

export function createNotesRuntime(options: NotesRuntimeOptions): NotesRuntime {
  const workspace = createNotesWorkspace(options)
  const links = new LinkDirectory({
    index: options.index,
    subscribeIndex: options.subscribeIndex,
  })
  const images = createImageLoader(options.fs)
  const now = options.now ?? (() => new Date())
  let focusNext: {
    path: VaultPath
    taskLine: number | null
    reveal: RevealTarget | null
  } | null = null
  const closeHandlers = new Map<string, (path: VaultPath) => void>()
  let explainNext: VaultPath | null = null
  const explainListeners = new Set<() => void>()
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
      focusNext = { path, taskLine: taskLine ?? null, reveal: null }
    },
    requestReveal(path, target) {
      focusNext = { path, taskLine: null, reveal: target }
    },
    takeFocus(path) {
      if (focusNext?.path !== path) return null
      const request = { taskLine: focusNext.taskLine, reveal: focusNext.reveal }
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
    explainDrafts: createExplainDrafts(options.local, options.vaultId),
    keepExplanation: (path, text) =>
      keepExplanation(
        {
          fs: options.fs,
          flushPending: options.flushPending ?? (() => workspace.flushAll()),
          linkTextFor: (target, from) => links.linkTextFor(target, from),
          // undefined, "cannot tell", while the index is not open or does not hold the note yet.
          noteId: async (target) => {
            const meta = await options.index()?.note(target)
            return meta === null || meta === undefined ? undefined : (meta.id ?? null)
          },
          recordStudied: options.recordStudied ?? (() => Promise.resolve('failed')),
          now,
        },
        path,
        text,
      ),
    requestExplain(path) {
      explainNext = path
      for (const listener of [...explainListeners]) listener()
    },
    takeExplain(path) {
      if (explainNext !== path) return false
      explainNext = null
      return true
    },
    subscribeExplain(listener) {
      explainListeners.add(listener)
      return () => {
        explainListeners.delete(listener)
      }
    },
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
