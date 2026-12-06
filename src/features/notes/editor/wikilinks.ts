import { Extension, InputRule, nodePasteRule, type JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import type { NodeView } from '@tiptap/pm/view'
import type { VaultPath } from '@/platform/types'
import { wikiLinkParts } from '@/features/notes/markdown/nodes'
import { splitWikiLink } from '@/features/notes/markdown/syntax'
import { notesStrings } from '@/features/notes/strings'
import type { EmbedPreview, NoteEditorContext } from './context'
import type { MarkdownPasteState } from './markdown-paste'
import { embedChip } from './dom'

const text = notesStrings.editor

// `[[target]]`, `[[target#heading|alias]]`, `![[embed]]`: the same shape the codec reads.
const TYPED = /(!?)\[\[([^[\]\n]+?)\]\]$/
const PASTED = /(!?)\[\[([^[\]\n]+?)\]\]/g

function attributesOf(match: RegExpMatchArray): Record<string, unknown> | null {
  const inner = match[2]
  if (inner === undefined || inner.trim() === '') return null
  return { ...splitWikiLink(inner, match[1] === '!') }
}

/**
 * Typing or pasting `[[x]]` makes a link node, as the codec would read it, instead of text that
 * would be saved escaped. Enter on a selected link opens it.
 */
export function wikiLinkRules(context: NoteEditorContext, paste: MarkdownPasteState) {
  return Extension.create({
    name: 'wikiLinkRules',
    // Before the paragraph and list keymaps, which would replace a selected link on Enter.
    priority: 200,

    addInputRules() {
      const type = this.editor.schema.nodes['wikiLink']
      if (type === undefined) return []
      return [
        new InputRule({
          find: TYPED,
          handler: ({ state, range, match }) => {
            const attrs = attributesOf(match)
            if (attrs === null) return null
            state.tr.replaceWith(range.from, range.to, type.create(attrs))
            return undefined
          },
        }),
      ]
    },

    addPasteRules() {
      const type = this.editor.schema.nodes['wikiLink']
      if (type === undefined) return []
      // Not for text the codec read (its links are nodes already) nor for text pasted as plain.
      return [
        nodePasteRule({
          find: PASTED,
          type,
          getAttributes: (match) => (paste.rulesOff ? null : attributesOf(match)),
        }),
      ]
    },

    addKeyboardShortcuts() {
      return {
        Enter: ({ editor }) => {
          const { selection } = editor.state
          if (!(selection instanceof NodeSelection)) return false
          if (selection.node.type.name !== 'wikiLink') return false
          activate(context, selection.node)
          return true
        },
      }
    },
  })
}

/** The words a link shows: its alias, or its target with the heading it points into. */
export function linkLabel(node: ProseMirrorNode | JSONContent): string {
  const parts = wikiLinkParts(node.attrs)
  if (parts.alias !== null) return parts.alias
  return parts.heading === null ? parts.target : `${parts.target} › ${parts.heading}`
}

function activate(context: NoteEditorContext, node: ProseMirrorNode, beside = false): void {
  const parts = wikiLinkParts(node.attrs)
  const resolved = context.links.resolve(parts.target, context.path())
  if (resolved !== null) context.openNote(resolved.path, beside ? { beside } : undefined)
  else if (!parts.embed) context.createLinkedNote(parts.target)
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i

function embedKind(
  target: string,
  resolved: VaultPath | null,
): 'image' | 'drawing' | 'note' | 'file' {
  const name = resolved ?? target
  if (IMAGE_EXTENSIONS.test(name)) return 'image'
  if (/\.excalidraw(\.md)?$/i.test(name)) return 'drawing'
  if (/\.md$/i.test(name) || !/\.[A-Za-z0-9]+$/.test(name)) return 'note'
  return 'file'
}

/**
 * How a link or an embed looks: a link names its note and shows whether it resolves; an image
 * embed shows the image from the vault; other embeds are a labelled chip for now. The view only
 * draws; it never changes the document.
 */
export class WikiLinkView implements NodeView {
  readonly dom: HTMLElement
  private node: ProseMirrorNode
  /** The image this view shows; acquire and release are paired per path. */
  private image: { path: VaultPath; element: HTMLImageElement | null; failed: boolean } | null =
    null
  /** The preview the app draws for this embed (a drawing), while the embed resolves to it. */
  private preview: { path: VaultPath; view: EmbedPreview } | null = null
  private readonly stopLinks: () => void
  private destroyed = false
  /** Whether the editor has this node selected (render rewrites the class list). */
  private selected = false

  constructor(
    node: ProseMirrorNode,
    private readonly context: NoteEditorContext,
  ) {
    this.node = node
    this.dom = document.createElement('span')
    this.dom.contentEditable = 'false'
    this.dom.addEventListener('click', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      // With the platform's modifier (⌘ or Ctrl), the note opens beside this one.
      activate(this.context, this.node, this.context.apple ? event.metaKey : event.ctrlKey)
    })
    this.stopLinks = context.links.subscribe(() => {
      this.render()
    })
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
    this.selected = true
    this.dom.classList.add('is-selected')
  }

  deselectNode(): void {
    this.selected = false
    this.dom.classList.remove('is-selected')
  }

  /** Clicks open the link; ProseMirror would only select the node. */
  stopEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click'
  }

  ignoreMutation(): boolean {
    return true
  }

  destroy(): void {
    this.destroyed = true
    this.stopLinks()
    this.releaseImage()
    this.releasePreview()
  }

  private render(): void {
    const parts = wikiLinkParts(this.node.attrs)
    const resolved = this.context.links.resolve(parts.target, this.context.path())
    const label = linkLabel(this.node)
    this.dom.removeAttribute('aria-label')
    this.dom.removeAttribute('title')
    if (!parts.embed) {
      this.releaseImage()
      this.releasePreview()
      this.dom.className = 'note-wikilink'
      // A link selected before its target resolved stays marked as selected.
      this.dom.classList.toggle('is-selected', this.selected)
      this.dom.dataset['state'] =
        resolved === null ? 'unresolved' : resolved.ambiguous ? 'ambiguous' : 'resolved'
      this.dom.setAttribute('role', 'link')
      this.dom.textContent = label
      if (resolved === null) this.dom.setAttribute('aria-label', text.link.unresolved(label))
      else if (resolved.ambiguous) this.dom.setAttribute('aria-label', text.link.ambiguous(label))
      if (resolved !== null) this.dom.title = resolved.path
      return
    }
    const kind = embedKind(parts.target, resolved?.path ?? null)
    this.dom.className = 'note-embed'
    this.dom.classList.toggle('is-selected', this.selected)
    this.dom.dataset['kind'] = kind
    this.dom.dataset['state'] = resolved === null ? 'unresolved' : 'resolved'
    this.dom.removeAttribute('role')
    if (kind === 'image' && resolved !== null) {
      this.releasePreview()
      this.showImage(resolved.path, label)
      return
    }
    this.releaseImage()
    if (resolved !== null && this.showPreview(resolved.path, label)) return
    this.releasePreview()
    const name =
      resolved === null
        ? text.embed.missing
        : kind === 'drawing'
          ? text.embed.drawing
          : kind === 'note'
            ? text.embed.note
            : text.embed.file
    this.dom.replaceChildren(embedChip(name, label))
  }

  private showImage(path: VaultPath, label: string): void {
    if (this.image?.path !== path) {
      this.releaseImage()
      const current = { path, element: null as HTMLImageElement | null, failed: false }
      this.image = current
      this.context.images.acquire(path).then(
        (url) => {
          if (this.destroyed || this.image !== current) return
          const element = document.createElement('img')
          element.src = url
          element.draggable = false
          current.element = element
          this.render()
        },
        () => {
          if (this.destroyed || this.image !== current) return
          current.failed = true
          this.render()
        },
      )
    }
    const image = this.image
    if (image.element !== null) {
      image.element.alt = label
      this.dom.replaceChildren(image.element)
    } else {
      this.dom.replaceChildren(
        embedChip(image.failed ? text.embed.missing : text.embed.loading, label),
      )
    }
  }

  /** A preview drawn by the app (a drawing); false when the app has none for this file. */
  private showPreview(path: VaultPath, label: string): boolean {
    if (this.preview?.path !== path) {
      this.releasePreview()
      const view = this.context.embeds?.create(path, label) ?? null
      if (view === null) return false
      this.preview = { path, view }
    }
    if (this.dom.firstChild !== this.preview.view.element) {
      this.dom.replaceChildren(this.preview.view.element)
    }
    return true
  }

  private releasePreview(): void {
    this.preview?.view.destroy()
    this.preview = null
  }

  private releaseImage(): void {
    if (this.image !== null) this.context.images.release(this.image.path)
    this.image = null
  }
}
