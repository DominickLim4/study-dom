import { Newspaper } from 'lucide-react'
import {
  contribute,
  defineModule,
  go,
  noteAccessorySlot,
  typedNotesSlot,
  type AnyModule,
} from '@/kernel'
import { pathKey } from '@/vault'
import { newPost, openDialog } from './dialog-requests'
import { blogLabels as text } from './labels'
import {
  BLOG_FOLDER,
  BLOG_ID,
  formatBlog,
  homePlace,
  parseBlog,
  postPath,
  type BlogLocation,
} from './places'
import { PostAccessory } from './post-accessory'
import { postTitles } from './post-titles'
import { BlogProvider } from './provider'

// The blog (posts are notes of blog/ with `type: post`) as the app sees it before its screen is
// loaded: where it lives in the address bar, its commands, its place in the navigation, in "Novo",
// in the opening and in the menu bar, its guide, the provider that makes posts and shows its
// dialogs from anywhere, and what it puts in the notes (a post's bar, a post's title). The screen
// comes on demand from ./route. This file stays light: it never imports ./index, the screens, the
// dialogs, the site, the vault's blog reader or the notes' Markdown reader.

export { BLOG_ID, type BlogLocation } from './places'

/** The blog's own settings note: a note of blog/, never a post. */
const SETTINGS_NOTE = pathKey(`${BLOG_FOLDER}/blog.md`)

export const blogModule: AnyModule = defineModule<BlogLocation>({
  id: BLOG_ID,
  label: text.name,
  route: {
    location: {
      parse: parseBlog,
      format: formatBlog,
      // A note of blog/ is shown as its post (blog.md is the blog's settings, a note).
      ofPath: (path) => {
        const below = path.split('/').slice(1)
        const post = pathKey(path) === SETTINGS_NOTE ? null : postPath(below)
        return post === null ? null : { kind: 'post', path: post }
      },
      // As before it became a module, it keeps out of the palette's recent places.
      recentKey: () => null,
      // The home, filtered or not; never a post.
      startsTour: (location) => location.kind === 'home',
    },
    load: () => import('./route').then((loaded) => ({ Screen: loaded.BlogRoute })),
    texts: { loading: text.loading, loadFailed: text.loadFailed },
  },
  provider: { Provider: BlogProvider },
  nav: {
    group: 'writing',
    order: 10,
    icon: Newspaper,
    opening: { order: 70, text: text.opening },
  },
  menu: () => import('./menu'),
  commands: [
    {
      id: 'nav.blog',
      title: text.goBlog,
      group: 'navigation',
      area: true,
      keywords: ['blog', 'posts', 'escrita', 'diario'],
      run: () => {
        go(homePlace())
      },
    },
    {
      id: 'blog.newPost',
      title: text.newPost,
      area: true,
      keywords: ['post', 'blog', 'novo', 'escrever', 'postagem'],
      run: newPost,
    },
    {
      id: 'blog.configure',
      title: text.configure,
      keywords: ['blog', 'nome', 'autor', 'descricao', 'sobre', 'configurar'],
      run: () => {
        openDialog('settings')
      },
    },
    {
      id: 'blog.export',
      title: text.exportSite,
      keywords: ['blog', 'site', 'html', 'zip', 'exportar', 'publicar'],
      run: () => {
        openDialog('export')
      },
    },
  ],
  create: [{ command: 'blog.newPost', label: text.newItem, section: 2, order: 10 }],
  // Its guide keeps the id 'blog': the guides a device has seen stay seen.
  tour: {
    steps: [
      { ...text.tour.write, target: 'blog-new' },
      { ...text.tour.posts, target: 'blog-posts' },
      { ...text.tour.sidebar, target: 'blog-sidebar' },
      { ...text.tour.more, target: 'blog-more' },
    ],
  },
  folders: [BLOG_FOLDER],
  slots: [
    contribute(noteAccessorySlot, 'post', PostAccessory),
    contribute(typedNotesSlot, 'post', postTitles),
  ],
})
