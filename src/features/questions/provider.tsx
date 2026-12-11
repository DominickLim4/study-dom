import { useEffect, useState, type ReactNode } from 'react'
import { go, useModuleHost } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { closeDialog, useDialogRequest } from './dialog-requests'
import { questionsLabels as text } from './labels'
import { topicPlace } from './places'

// Questões' provider, mounted around the shell while a vault is open: its dialogs (Nova questão,
// Novo tema, Importar questões…, Gerar com IA) are asked for from anywhere (the palette, "Novo",
// the screen) and shown here. Their code arrives on the first request; until then nothing of them
// is loaded. Light: the first load carries it, never the dialogs.

type Dialogs = typeof import('./dialogs')

let loading: Promise<Dialogs> | null = null

/** The dialogs' code, kept once it arrived; a failed load is forgotten, so the next try loads. */
function loadDialogs(): Promise<Dialogs> {
  loading ??= import('./dialogs').catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

export function QuestionsProvider({ children }: { children: ReactNode }) {
  const { announce } = useModuleHost()
  const vault = useOpenVault()
  const dialog = useDialogRequest()
  const [loaded, setLoaded] = useState<Dialogs | null>(null)

  const asked = dialog !== null
  useEffect(() => {
    if (!asked || loaded !== null) return undefined
    let current = true
    loadDialogs().then(
      (dialogs) => {
        if (current) setLoaded(dialogs)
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
  }, [announce, asked, loaded])

  // A request left open does not outlive the vault it was made in.
  useEffect(() => closeDialog, [])

  const done = (path: VaultPath, message: string) => {
    announce(message, 'positive', {
      action: {
        label: text.openTopic,
        run: () => {
          go(topicPlace(path))
        },
      },
    })
  }

  return (
    <>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.QuestionDialog
            key={`question-${vault.info.vaultId}`}
            mode={
              dialog?.kind === 'question'
                ? { kind: 'new', ...(dialog.topic === undefined ? {} : { topic: dialog.topic }) }
                : null
            }
            onClose={closeDialog}
            onSaved={done}
          />
          <loaded.TopicDialog
            key={`topic-${vault.info.vaultId}`}
            open={dialog?.kind === 'topic'}
            onClose={closeDialog}
            onCreated={(path, message) => {
              announce(message, 'positive')
              go(topicPlace(path))
            }}
          />
          <loaded.PasteDialog
            key={`paste-${vault.info.vaultId}`}
            request={
              dialog?.kind === 'paste'
                ? {
                    mode: dialog.mode,
                    ...(dialog.topic === undefined ? {} : { topic: dialog.topic }),
                  }
                : null
            }
            onClose={closeDialog}
            onWritten={done}
          />
        </>
      )}
    </>
  )
}
