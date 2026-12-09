import type { VaultPath } from '@/platform/types'
import { keepPreviousVersion, type TrashItem } from '@/vault/trash'
import { ToolStateError } from './errors'
import type { OpenedVault } from './vault'

// What makes an edit by the server safe to make (docs/architecture.md, "Servidor MCP", second
// writer rules). Read before write: every editable thing a read tool shows comes with a revision,
// a digest of the file's whole text, and an edit names the revision it was made from; when the file
// no longer has that text, nothing is written. The previous version is kept: before a file is
// written over, the text it had goes to the vault's trash as the app keeps a deleted file.

/** 32 hexadecimal digits: the first 128 bits of the SHA-256 of the file's UTF-8 text. */
export const REVISION_PATTERN = /^[0-9a-f]{32}$/u

const encoder = new TextEncoder()

/** The revision of a file's whole text (frontmatter included), derived from its content only. */
export async function revisionOf(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  return Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Throws a ToolStateError, and so stops the edit before anything is written, when `text` (the file
 * as just read) is not the version `revision` names. `what` names the thing ('a aula "Heaps"'),
 * `readAgain` the call that gives its current revision.
 */
export async function checkRevision(
  revision: string,
  text: string,
  what: string,
  readAgain: string,
): Promise<void> {
  if ((await revisionOf(text)) === revision) return
  throw new ToolStateError(
    `${what} não está mais na versão que você leu (a revisão ${revision} não é a do arquivo agora: ele mudou, talvez no app, ou a revisão é de outra coisa). Nada foi gravado. Chame ${readAgain} de novo, refaça a mudança sobre o texto atual e mande a revisão nova.`,
  )
}

/** Keeps `text`, the version of `path` about to be written over, in the vault's trash. */
export async function keepPrevious(
  vault: OpenedVault,
  path: VaultPath,
  text: string,
  now: Date,
): Promise<TrashItem> {
  try {
    return await keepPreviousVersion(vault.fs, path, text, now)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new ToolStateError(
      `A versão atual de ${path} não pôde ser guardada na lixeira antes da mudança (${reason.slice(0, 200)}), então nada foi alterado. Tente de novo; se repetir, avise a pessoa.`,
    )
  }
}

/** Where the previous version of a file went and how the person gets it back, for an answer. */
export function previousVersionNote(items: readonly TrashItem[]): string {
  if (items.length === 0) return ''
  const names = items.map((item) => item.originalPath).join(', ')
  return items.length === 1
    ? `A versão anterior ficou na lixeira do cofre (.studydom/trash/${items[0]?.id ?? ''}): no app, Notas › Lixeira, item ${names}; "Restaurar" a põe ao lado da atual (com " 2" no nome), sem substituir nada.`
    : `As versões anteriores ficaram na lixeira do cofre, uma por arquivo (${names}): no app, Notas › Lixeira; "Restaurar" põe cada uma ao lado da atual (com " 2" no nome), sem substituir nada.`
}
