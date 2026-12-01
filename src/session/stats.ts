import type { VaultFS } from '@/platform/types'
import { ARCHIVE_LIMITS, META_DIR, type ArchiveLimits } from '@/vault'

export interface VaultStats {
  /** Every file, the app's own metadata included: what an export would hold. */
  files: number
  bytes: number
  /** Files outside the app's metadata folder: what the person put in the vault. */
  contentFiles: number
  /** An export of this vault could not be imported back (exports are uncapped, imports are not). */
  exceedsImportLimits: boolean
}

export async function measureVault(
  fs: VaultFS,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): Promise<VaultStats> {
  const entries = await fs.list('', { recursive: true })
  let files = 0
  let bytes = 0
  let contentFiles = 0
  for (const entry of entries) {
    if (entry.kind !== 'file') continue
    files++
    bytes += entry.size
    if (entry.path !== META_DIR && !entry.path.startsWith(`${META_DIR}/`)) contentFiles++
  }
  return {
    files,
    bytes,
    contentFiles,
    exceedsImportLimits: files > limits.maxFiles || bytes > limits.maxTotalBytes,
  }
}
