import type { VaultFS, VaultPath } from '@/platform/types'
import { addAttachment } from '@/vault'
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

/** Everything the notes area keeps for one open vault, made when it is first needed. */
export interface NotesRuntime {
  vaultId: string
  fs: VaultFS
  workspace: NotesWorkspace
  links: LinkDirectory
  images: ImageLoader
  storeAttachment(file: File): Promise<VaultPath>
  /** The next time `path` is shown, its editor takes the keyboard focus (a note just created). */
  requestFocus(path: VaultPath): void
  /** True once for a note whose focus was requested. */
  takeFocus(path: VaultPath): boolean
  /** Where each note's pane was scrolled, kept while the page lives. */
  scroll: Map<VaultPath, number>
  /** Closes a tab the way its close button does (asking before dropping unsaved text). */
  requestClose(path: VaultPath): void
  /** Set by the notes area while it is shown, which handles requestClose. */
  setCloseHandler(handler: ((path: VaultPath) => void) | null): void
  canClose(): boolean
  dispose(): void
}

export function createNotesRuntime(options: NotesWorkspaceOptions): NotesRuntime {
  const workspace = createNotesWorkspace(options)
  const links = new LinkDirectory({
    index: options.index,
    subscribeIndex: options.subscribeIndex,
  })
  const images = createImageLoader(options.fs)
  const now = options.now ?? (() => new Date())
  let focusNext: VaultPath | null = null
  let closeHandler: ((path: VaultPath) => void) | null = null
  return {
    vaultId: options.vaultId,
    fs: options.fs,
    workspace,
    links,
    images,
    scroll: new Map(),
    requestFocus(path) {
      focusNext = path
    },
    takeFocus(path) {
      if (focusNext !== path) return false
      focusNext = null
      return true
    },
    requestClose(path) {
      closeHandler?.(path)
    },
    setCloseHandler(handler) {
      closeHandler = handler
    },
    canClose: () => closeHandler !== null,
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
