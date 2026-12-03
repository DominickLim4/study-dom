import { useMemo } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, type Measured } from '@/session'
import { ATTACHMENTS_DIR, pathKey, type VaultIndex } from '@/vault'
import { affectsBlog, readBlog, type Blog } from '@/vault/lazy'

// The blog of the open vault, read again whenever something under blog/ changes (a post saved,
// blog.md configured) or an attachment does (an image a post shows). With it, the vault's files,
// for the links and images of the posts, which resolve as they do in the notes.

export interface BlogData {
  blog: Blog
  files: VaultPath[]
}

const ATTACHMENTS = `${pathKey(ATTACHMENTS_DIR)}/`

function affects(paths: VaultPath[]): boolean {
  return affectsBlog(paths) || paths.some((path) => pathKey(path).startsWith(ATTACHMENTS))
}

export function useBlogData(): Measured<BlogData> {
  const vault = useOpenVault()
  const read = useMemo(
    () => async (index: VaultIndex) => {
      const [blog, tree] = await Promise.all([readBlog(vault.fs), index.tree()])
      return {
        blog,
        files: tree.filter((entry) => entry.kind === 'file').map((entry) => entry.path),
      }
    },
    [vault],
  )
  return useIndexData(read, affects)
}
