import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { NoteAccessoryProps, TypedNotes } from '@/features/notes'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { pathKey } from '@/vault'
import { registerCommands } from './commands/registry'
import { downloadFile } from './download'
import { usePaneActions } from './panes/pane-actions'
import { usePaneScope } from './panes/panes-host'
import { navigate, routeHref } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'
import { useTheme } from './theme/ThemeContext'
import { DEFAULT_THEME_FOR, isThemeId } from '@/ui/themes'
import { createPostCatalog } from './typed-notes'

// The blog for the whole app: the feature and the notes' Markdown codec load on first use;
// "Novo post", "Configurar blog" and "Exportar como site" work from anywhere (the "Novo" menu, the
// palette); a post's bar in the notes editor and the titles of posts in headers and tabs.

export interface LoadedBlog {
  module: typeof import('@/features/blog')
  /** The notes' Markdown codec, which the blog draws posts with. */
  parse: (markdown: string) => import('@/features/blog').DocNode
}

let blogPromise: Promise<LoadedBlog> | null = null

export function loadBlog(): Promise<LoadedBlog> {
  const promise = (blogPromise ??= Promise.all([
    import('@/features/blog'),
    import('@/features/notes/markdown/codec'),
  ]).then(
    ([module, codec]) => ({ module, parse: codec.parseMarkdown }),
    (error: unknown) => {
      blogPromise = null
      throw error
    },
  ))
  return promise
}

interface BlogHost {
  ensure: () => Promise<LoadedBlog>
  loaded: LoadedBlog | null
  newPost: () => void
  configure: () => void
  exportSite: () => void
  /** True once for a post just created, so its bar's title takes the keyboard. */
  takeTitleFocus: (path: VaultPath) => boolean
  /** The titles of posts, for the notes' headers and tabs. */
  postTitles: TypedNotes
}

const BlogHostContext = createContext<BlogHost | null>(null)

type Dialog = 'settings' | 'export' | null

export function BlogHostProvider({ children }: { children: ReactNode }) {
  const announce = useAnnounce()
  const vault = useOpenVault()
  const session = useSession()
  // A created theme is not a site's: the site takes the built-in theme of the same scheme.
  const { theme: shown, resolved } = useTheme()
  const theme = isThemeId(shown) ? shown : DEFAULT_THEME_FOR[resolved]
  const [loaded, setLoaded] = useState<LoadedBlog | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const focusTitle = useRef<string | null>(null)

  const ensure = useCallback(() => {
    const promise = loadBlog()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const open = useCallback(
    (next: NonNullable<Dialog>) => {
      ensure().then(
        () => {
          setDialog(next)
        },
        () => {
          announce(strings.blog.loadFailed, 'negative')
        },
      )
    },
    [announce, ensure],
  )

  const newPost = useCallback(() => {
    ensure()
      .then(({ module }) => module.createPost(vault.fs, strings.blog.newPostTitle))
      .then(
        (path) => {
          focusTitle.current = pathKey(path)
          announce(strings.blog.created, 'positive')
          navigate({ name: 'note', path })
        },
        () => {
          announce(strings.blog.createFailed, 'negative')
        },
      )
  }, [announce, ensure, vault])

  const postTitles = useMemo(
    () =>
      createPostCatalog({
        fs: () => vault.fs,
        index: session.index,
        subscribeIndex: session.subscribeIndex,
      }),
    [session, vault],
  )
  useEffect(() => postTitles.start(), [postTitles])

  const host = useMemo<BlogHost>(
    () => ({
      ensure,
      loaded,
      newPost,
      configure: () => {
        open('settings')
      },
      exportSite: () => {
        open('export')
      },
      takeTitleFocus: (path) => {
        if (focusTitle.current !== pathKey(path)) return false
        focusTitle.current = null
        return true
      },
      postTitles,
    }),
    [ensure, loaded, newPost, open, postTitles],
  )

  const close = (isOpen: boolean) => {
    if (!isOpen) setDialog(null)
  }
  return (
    <BlogHostContext value={host}>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.module.BlogSettingsDialog
            key={`settings-${vault.info.vaultId}`}
            open={dialog === 'settings'}
            onOpenChange={close}
            announce={(message, tone = 'positive') => {
              announce(message, tone)
            }}
          />
          <loaded.module.ExportSiteDialog
            key={`export-${vault.info.vaultId}`}
            open={dialog === 'export'}
            onOpenChange={close}
            theme={theme}
            parse={loaded.parse}
            download={(bytes, fileName) => {
              downloadFile(bytes, fileName)
            }}
            announce={(message, tone = 'positive') => {
              announce(message, tone)
            }}
          />
        </>
      )}
    </BlogHostContext>
  )
}

export function useBlogHost(): BlogHost {
  const host = useContext(BlogHostContext)
  if (host === null) throw new Error('useBlogHost needs a BlogHostProvider above it')
  return host
}

/** A post's bar in the notes editor, once the blog's module is loaded (it loads it). */
export function PostAccessory(props: NoteAccessoryProps) {
  const { ensure, loaded, takeTitleFocus } = useBlogHost()
  const pane = usePaneScope()
  const panes = usePaneActions()
  useEffect(() => {
    if (loaded === null) void ensure().catch(() => undefined)
  }, [ensure, loaded])
  if (loaded === null || props.placement !== 'top') return null
  const { PostBar } = loaded.module
  return (
    <PostBar
      {...props}
      postHref={(path) => routeHref({ name: 'post', path })}
      openPost={(path, beside) => {
        if (beside) void panes.openBeside({ name: 'post', path })
        else pane.navigate({ name: 'post', path })
      }}
      takeTitleFocus={takeTitleFocus}
    />
  )
}

/** The blog's commands of the palette; in the shell. */
export function useBlogCommands(): void {
  const { newPost, configure, exportSite } = useBlogHost()
  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.blog',
          title: strings.blog.goBlog,
          group: strings.commands.groups.navigation,
          keywords: ['blog', 'posts', 'escrita', 'diario'],
          run: () => {
            navigate({ name: 'blog', label: null, month: null, page: 1 })
          },
        },
        {
          id: 'blog.newPost',
          title: strings.blog.newPost,
          group: strings.commands.groups.blog,
          keywords: ['post', 'blog', 'novo', 'escrever', 'postagem'],
          run: newPost,
        },
        {
          id: 'blog.configure',
          title: strings.blog.configure,
          group: strings.commands.groups.blog,
          keywords: ['blog', 'nome', 'autor', 'descricao', 'sobre', 'configurar'],
          run: configure,
        },
        {
          id: 'blog.export',
          title: strings.blog.exportSite,
          group: strings.commands.groups.blog,
          keywords: ['blog', 'site', 'html', 'zip', 'exportar', 'publicar'],
          run: exportSite,
        },
      ]),
    [configure, exportSite, newPost],
  )
}
