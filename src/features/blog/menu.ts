import type { ModuleMenu } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { heading, quiet, separator, withMeta, type MenuBarEntry } from '@/ui/menu-bar-entries'
import { labelCounts, publishedPosts, readBlog } from '@/vault/lazy'
import { blogLabels } from './labels'
import type { BlogLocation } from './places'
import { HOME } from './services'

// The blog's menu in the menu bar: its labels with their counts (a submenu, cut with "Ver todos")
// and its latest published posts. Read in the background, with the vault's blog reader (it parses
// YAML), so this file loads when the bar is shown, never with ./module.

const text = blogLabels.menu

/** The blog's home, unfiltered. */
const home = { kind: 'home', ...HOME } as const satisfies BlogLocation

/** The latest published posts the menu lists. */
const RECENT_POSTS = 6

/** What the menu lists: every label with its count, and the latest published posts. */
export interface BlogMenuData {
  labels: { label: string; count: number }[]
  recent: { path: VaultPath; title: string }[]
}

export const menu: ModuleMenu<BlogLocation, BlogMenuData> = {
  read: async ({ fs }) => {
    const posts = publishedPosts((await readBlog(fs)).posts)
    return {
      labels: labelCounts(posts),
      recent: posts.slice(0, RECENT_POSTS).map(({ path, title }) => ({ path, title })),
    }
  },
  entries: (context, blog) => {
    if (blog === null) return [quiet('blog-loading', text.reading)]
    const labels: MenuBarEntry = {
      ...context.item('blog-labels', text.labels, home),
      // A submenu: never the place on screen itself.
      current: false,
      children: () =>
        blog.labels.length === 0
          ? [quiet('blog-labels-none', text.noLabels)]
          : context.capped(
              'blog-labels',
              blog.labels.map(({ label, count }) =>
                withMeta(
                  context.item(`label:${label}`, label, { ...home, label }),
                  count.toLocaleString('pt-BR'),
                  text.countSpoken(label, count),
                ),
              ),
              home,
            ),
    }
    const entries: MenuBarEntry[] = [
      labels,
      separator('blog-sep'),
      heading('blog-recent', text.recent),
    ]
    if (blog.recent.length === 0) entries.push(quiet('blog-none', text.noPosts))
    for (const post of blog.recent) {
      entries.push(context.item(`post:${post.path}`, post.title, { kind: 'post', path: post.path }))
    }
    return entries
  },
}
