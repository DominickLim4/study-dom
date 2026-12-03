import type { VaultPath } from '@/platform/types'
import type { DocNode } from './html'

/** What the blog home shows: every post, or those of a label or a month; a page of them. */
export interface BlogHomeView {
  label: string | null
  /** 'AAAA-MM' */
  month: string | null
  /** 1-based. */
  page: number
}

export type BlogView = ({ kind: 'home' } & BlogHomeView) | { kind: 'post'; path: VaultPath }

/** What the blog's screens need from the app; navigation stays in the pane they are shown in. */
export interface BlogServices {
  homeHref: (view: BlogHomeView) => string
  postHref: (path: VaultPath) => string
  /** A note in the notes editor. */
  noteHref: (path: VaultPath) => string
  /** `beside`: in the pane beside this one. */
  openHome: (view: BlogHomeView, beside?: boolean) => void
  openPost: (path: VaultPath, beside?: boolean) => void
  /** Opens the post's note in the notes editor. */
  editPost: (path: VaultPath, beside?: boolean) => void
  newPost: () => void
  configure: () => void
  exportSite: () => void
  /** The notes' Markdown codec: a body to its document. */
  parse: (markdown: string) => DocNode
}

export const HOME: BlogHomeView = { label: null, month: null, page: 1 }
