import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { NodeView } from '@tiptap/pm/view'
import type { VaultPath } from '@/platform/types'
import { dirname, normalizePath } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import type { NoteEditorContext } from './context'
import { embedChip } from './dom'

const text = notesStrings.editor.embed

/**
 * The vault file a Markdown image (`![alt](src)`) points to, relative to the note: null for an
 * address outside the vault. Nothing outside the vault is ever loaded.
 */
export function imagePath(src: string, from: VaultPath): VaultPath | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null
  let decoded = src
  try {
    decoded = decodeURI(src)
  } catch {
    // Kept as written.
  }
  const fromRoot = decoded.startsWith('/')
  const relative = fromRoot ? decoded.slice(1) : decoded
  const base = fromRoot ? '' : dirname(from)
  const segments = base === '' ? [] : base.split('/')
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (segments.pop() === undefined) return null
    } else {
      segments.push(segment)
    }
  }
  try {
    return normalizePath(segments.join('/'))
  } catch {
    return null
  }
}

/** Shows a Markdown image from the vault; an outside address shows as a chip, never fetched. */
export class NoteImageView implements NodeView {
  readonly dom: HTMLElement
  private node: ProseMirrorNode
  private acquired: VaultPath | null = null
  private destroyed = false

  constructor(
    node: ProseMirrorNode,
    private readonly context: NoteEditorContext,
  ) {
    this.node = node
    this.dom = document.createElement('span')
    this.dom.className = 'note-embed'
    this.dom.dataset['kind'] = 'image'
    this.dom.contentEditable = 'false'
    this.render()
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false
    const changed = JSON.stringify(node.attrs) !== JSON.stringify(this.node.attrs)
    this.node = node
    if (changed) this.render()
    return true
  }

  selectNode(): void {
    this.dom.classList.add('is-selected')
  }

  deselectNode(): void {
    this.dom.classList.remove('is-selected')
  }

  ignoreMutation(): boolean {
    return true
  }

  destroy(): void {
    this.destroyed = true
    this.release()
  }

  private render(): void {
    const src = typeof this.node.attrs['src'] === 'string' ? this.node.attrs['src'] : ''
    const alt = typeof this.node.attrs['alt'] === 'string' ? this.node.attrs['alt'] : ''
    const path = imagePath(src, this.context.path())
    this.release()
    if (path === null) {
      this.dom.replaceChildren(embedChip(text.remote, src))
      return
    }
    this.acquired = path
    this.dom.replaceChildren(embedChip(text.loading, alt === '' ? src : alt))
    this.context.images.acquire(path).then(
      (url) => {
        if (this.destroyed || this.acquired !== path) return
        const img = document.createElement('img')
        img.src = url
        img.alt = alt
        img.draggable = false
        this.dom.replaceChildren(img)
      },
      () => {
        if (this.destroyed || this.acquired !== path) return
        this.dom.replaceChildren(embedChip(text.missing, src))
      },
    )
  }

  private release(): void {
    if (this.acquired !== null) this.context.images.release(this.acquired)
    this.acquired = null
  }
}
