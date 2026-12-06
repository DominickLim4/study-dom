import { useState, type CSSProperties } from 'react'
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

/** Right after the backup reminder, in the greeting's entrance. */
const RISE = { '--i': 4 } as CSSProperties

/**
 * One quiet line under the date when a copy is owed and the browser wants the person to allow it;
 * nothing otherwise. The button is the person's click the browser needs to ask.
 */
export function FolderCopyNotice() {
  const folderBackup = useFolderBackup()
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null)
  const [acting, setActing] = useState(false)

  if (outcome !== null) {
    return (
      <p
        className="home-backup"
        data-failed={outcome.ok ? undefined : ''}
        role={outcome.ok ? 'status' : 'alert'}
      >
        {outcome.message}
      </p>
    )
  }
  const snapshot = folderBackup?.snapshot
  if (folderBackup === null || snapshot?.status !== 'on') return null
  if (!acting && (snapshot.access !== 'prompt' || !snapshot.due)) return null
  const { backup } = folderBackup
  const folderName = snapshot.folderName

  return (
    <p className="home-backup" data-rise="" style={RISE}>
      <span>{text.waiting(folderName)}</span>{' '}
      <button
        type="button"
        className="home-backup-action"
        disabled={acting}
        aria-busy={acting || undefined}
        onClick={() => {
          setActing(true)
          backup
            .copyNow()
            .then(
              (result) => {
                setOutcome(
                  result.ok
                    ? { ok: true, message: text.copied(folderName) }
                    : { ok: false, message: text.failed },
                )
              },
              () => {
                setOutcome({ ok: false, message: text.failed })
              },
            )
            .finally(() => {
              setActing(false)
            })
        }}
      >
        {acting ? text.copying : text.allow}
      </button>
    </p>
  )
}
