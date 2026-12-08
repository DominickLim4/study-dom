import type { VaultFS } from '@/platform/types'
import { createIndex, createMemoryIndexCache, type VaultIndexHandle } from '@/vault'
import { SCHEMA_VERSION, openVault, type VaultInfo } from '@/vault/vault'
import { ToolStateError } from './errors'
import { secondWriter } from './second-writer'

// One tool call's view of the vault: the folder found for this call, checked to hold a vault this
// version of the app knows, behind the second writer's rules, with an index built on demand in
// memory (nothing derived is written anywhere) and dropped when the call ends.

/** A vault folder as the server reaches it; `close` lets go of it. */
export interface VaultFolder {
  fs: VaultFS
  /** The folder's own name, for messages (never the whole path). */
  name: string
  close(): void
}

/** Finds and opens the vault folder for one call; throws ToolStateError when there is none. */
export type VaultSource = () => Promise<VaultFolder>

export interface OpenedVault {
  /** The vault behind the second writer's rules. */
  fs: VaultFS
  info: VaultInfo
  folder: string
  /** The index of the vault as it is now (built once per call, on first use). */
  index(): VaultIndexHandle
}

async function open(source: VaultSource): Promise<{ vault: OpenedVault; close: () => void }> {
  const folder = await source()
  let result
  try {
    result = await openVault(folder.fs)
  } catch (error) {
    folder.close()
    throw error
  }
  switch (result.status) {
    case 'ok':
      break
    case 'empty':
      folder.close()
      throw new ToolStateError(
        `A pasta "${folder.name}" não é um cofre do study-dom (não tem .studydom/vault.json). Confira no app qual pasta é o cofre, ou o caminho informado ao servidor.`,
      )
    case 'newer-schema':
      folder.close()
      throw new ToolStateError(
        `O cofre "${folder.name}" é de uma versão mais nova do app (esquema ${String(result.found)}; este servidor conhece até ${String(SCHEMA_VERSION)}). Atualize o study-dom e gere o servidor de novo (npm run build:mcp). Nada foi lido nem gravado.`,
      )
    case 'corrupt':
      folder.close()
      throw new ToolStateError(
        `O cofre "${folder.name}" não pôde ser aberto: ${result.reason}. Abra-o no app para ver o que houve. Nada foi gravado.`,
      )
  }
  const fs = secondWriter(folder.fs)
  const { info } = result.vault
  let index: VaultIndexHandle | null = null
  return {
    vault: {
      fs,
      info,
      folder: folder.name,
      index: () => (index ??= createIndex(fs, info.vaultId, createMemoryIndexCache())),
    },
    close: () => {
      index?.dispose()
      folder.close()
    },
  }
}

/** Runs `task` on the vault `source` finds now, and lets go of it afterwards. */
export async function withVault<T>(
  source: VaultSource,
  task: (vault: OpenedVault) => Promise<T>,
): Promise<T> {
  const { vault, close } = await open(source)
  try {
    return await task(vault)
  } finally {
    close()
  }
}
