import { useEffect, useState, type ReactNode } from 'react'
import { go, useModuleHost, type MarkdownNode } from '@/kernel'
import { useOpenVault, useSession } from '@/session'
import { downloadFile } from '@/ui/download'
import { closeDialog, markTitleFocus, provideNewPost, useDialogRequest } from './dialog-requests'
import { blogLabels as text } from './labels'
import { createPostCatalog, postTitles } from './post-titles'

// The blog's provider, mounted around the shell while a vault is open: it makes new posts (asked
// from the palette, "Novo" or the screen), shows "Configurar blog" and "Exportar como site" when
// asked, and feeds the titles of the open vault's posts to the notes. The dialogs' code and the
// notes' Markdown reader arrive on the first request; until then nothing of them is loaded.

type Dialogs = typeof import('./dialogs')

interface Loaded {
  dialogs: Dialogs
  parse: (markdown: string) => MarkdownNode
}

let loadingDialogs: Promise<Dialogs> | null = null

/** The dialogs' code, kept once it arrived; a failed load is forgotten, so the next try loads. */
function loadDialogs(): Promise<Dialogs> {
  loadingDialogs ??= import('./dialogs').catch((error: unknown) => {
    loadingDialogs = null
    throw error
  })
  return loadingDialogs
}

export function BlogProvider({ children }: { children: ReactNode }) {
  const host = useModuleHost()
  const { announce, markdown } = host
  const vault = useOpenVault()
  const session = useSession()
  const dialog = useDialogRequest()
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  // The titles of this vault's posts, while it is open.
  useEffect(() => {
    const catalog = createPostCatalog({
      fs: () => vault.fs,
      index: session.index,
      subscribeIndex: session.subscribeIndex,
    })
    const stop = catalog.start()
    const detach = postTitles.attach(catalog)
    return () => {
      detach()
      stop()
    }
  }, [session, vault])

  useEffect(
    () =>
      provideNewPost(() => {
        import('./new-post')
          .then(({ createPost }) => createPost(vault.fs, text.newPostTitle))
          .then(
            (path) => {
              markTitleFocus(path)
              announce(text.created, 'positive')
              go({ name: 'note', path })
            },
            () => {
              announce(text.createFailed, 'negative')
            },
          )
      }),
    [announce, vault],
  )

  const asked = dialog !== null
  useEffect(() => {
    if (!asked || loaded !== null) return undefined
    let current = true
    Promise.all([loadDialogs(), markdown()]).then(
      ([dialogs, parse]) => {
        if (current) setLoaded({ dialogs, parse })
      },
      () => {
        if (!current) return
        closeDialog()
        announce(text.loadFailed, 'negative')
      },
    )
    return () => {
      current = false
    }
  }, [announce, asked, loaded, markdown])

  // Nothing asked for outlives the vault it was asked in.
  useEffect(
    () => () => {
      closeDialog()
      markTitleFocus(null)
    },
    [],
  )

  const close = (isOpen: boolean) => {
    if (!isOpen) closeDialog()
  }
  const say = (message: string, tone: 'positive' | 'negative' = 'positive') => {
    announce(message, tone)
  }
  return (
    <>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.dialogs.BlogSettingsDialog
            key={`settings-${vault.info.vaultId}`}
            open={dialog === 'settings'}
            onOpenChange={close}
            announce={say}
          />
          <loaded.dialogs.ExportSiteDialog
            key={`export-${vault.info.vaultId}`}
            open={dialog === 'export'}
            onOpenChange={close}
            theme={host.builtInTheme()}
            parse={loaded.parse}
            download={(bytes, fileName) => {
              downloadFile(bytes, fileName)
            }}
            announce={say}
          />
        </>
      )}
    </>
  )
}
