import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { createVault } from '@/vault/vault'
import type { VaultSource } from '@/mcp/vault'

/** A vault in memory, created by the app's own createVault. */
export async function memoryVault(): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await createVault(fs, new Date(Date.UTC(2026, 11, 1)))
  return fs
}

/** A source that hands the tools `fs` on every call; `closed` counts the calls that let go. */
export function sourceOf(fs: VaultFS, name = 'Cofre'): VaultSource & { closed: number } {
  const source = Object.assign(
    () => {
      return Promise.resolve({
        fs,
        name,
        close: () => {
          source.closed++
        },
      })
    },
    { closed: 0 },
  )
  return source
}

/** Every file of the vault but the app's own folder, with its text. */
export async function vaultFiles(fs: VaultFS): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind !== 'file' || entry.path.startsWith('.studydom/')) continue
    files[entry.path] = (await fs.readText(entry.path)).text
  }
  return files
}
