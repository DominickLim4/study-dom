import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useFolderBackup } from '@/session'

// Kept apart from the rest of the Home on purpose: its only job is the one moment the automatic
// copy needs the person (the browser asks for access to the folder again only after a click).

const text = {
  waiting: (folder: string) =>
    `A cópia automática para a pasta ${folder} espera sua permissão para gravar.`,
  allow: 'Permitir cópia',
  copying: 'Copiando…',
  copied: (folder: string) => `Cópia salva na pasta ${folder}.`,
  failed: 'A cópia não foi feita. Veja o que houve em Configurações › Dados.',
}

/** Right after the date, in the greeting's entrance (where the backup reminder would be). */
const RISE = { '--i': 4 } as CSSProperties

export interface FolderCopyNoticeProps {
  /** Says how the copy went, in the app's status line. */
  announce: (message: string, tone: 'positive' | 'negative') => void
  /**
   * Called when the line went away under the keyboard (the copy was made, or the browser said no):
   * the place the keyboard goes to, one that stays (Início's heading).
   */
  onLeave: () => void
  /** What the line shows while the copy needs nothing from the person (the backup reminder). */
  fallback?: ReactNode
}

/**
 * One quiet line under the date when a copy is owed and the browser wants the person to allow it;
 * `fallback` otherwise, so Início has one sentence about copies at a time. The button is the
 * person's click the browser needs to ask. The outcome is announced; the keyboard never falls to
 * the page: it stays on the button while it is there, else goes where `onLeave` sends it.
 */
export function FolderCopyNotice({ announce, onLeave, fallback = null }: FolderCopyNoticeProps) {
  const folderBackup = useFolderBackup()
  const [acting, setActing] = useState(false)
  // Counts the answers; each one decides where the keyboard goes once the line is drawn again.
  const [answered, setAnswered] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const hadFocus = useRef(false)

  useEffect(() => {
    if (answered === 0 || !hadFocus.current) return
    hadFocus.current = false
    // Only when the keyboard was on the button and nothing else took it meanwhile.
    const active = document.activeElement
    if (active !== null && active !== document.body && active !== button.current) return
    if (button.current === null) onLeave()
    else button.current.focus()
  }, [answered, onLeave])

  const snapshot = folderBackup?.snapshot
  if (folderBackup === null || snapshot?.status !== 'on') return fallback
  if (!acting && (snapshot.access !== 'prompt' || !snapshot.due)) return fallback
  const { backup } = folderBackup
  const folderName = snapshot.folderName

  function allow() {
    if (acting) return
    hadFocus.current = document.activeElement === button.current
    setActing(true)
    backup
      .copyNow()
      .then(
        (result) => {
          if (result.ok) announce(text.copied(folderName), 'positive')
          else announce(text.failed, 'negative')
        },
        () => {
          announce(text.failed, 'negative')
        },
      )
      .finally(() => {
        setActing(false)
        setAnswered((count) => count + 1)
      })
  }

  return (
    <p className="home-backup" data-rise="" style={RISE}>
      <span>{text.waiting(folderName)}</span>{' '}
      <button
        ref={button}
        type="button"
        className="home-backup-action"
        // Not `disabled`: a disabled button drops the keyboard focus to the page.
        aria-disabled={acting || undefined}
        aria-busy={acting || undefined}
        onClick={allow}
      >
        {acting ? text.copying : text.allow}
      </button>
    </p>
  )
}
