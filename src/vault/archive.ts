import { VaultFsError, isVaultFsError, type Platform, type VaultFS } from '@/platform/types'
import {
  MAX_VAULT_INFO_BYTES,
  VAULT_INFO_PATH,
  parseVaultInfo,
  type Vault,
  type VaultInfo,
} from './vault'
import {
  ZipFormatError,
  extractBytes,
  extractEntry,
  readZipEntries,
  writeZip,
  type ZipEntry,
  type ZipInput,
} from './zip'

export interface ArchiveLimits {
  maxFiles: number
  maxTotalBytes: number
}

/** Counted on what the archive really holds: entries in its directory, bytes after decompression. */
export const ARCHIVE_LIMITS: ArchiveLimits = { maxFiles: 50_000, maxTotalBytes: 1024 ** 3 }

export type ArchiveProblem = 'not-a-zip' | 'no-vault' | 'newer-schema' | 'unsafe-path' | 'too-large'

export class ArchiveError extends Error {
  problem: ArchiveProblem

  constructor(problem: ArchiveProblem, options?: { cause?: unknown }) {
    super(
      `archive refused: ${problem}`,
      options?.cause === undefined ? {} : { cause: options.cause },
    )
    this.name = 'ArchiveError'
    this.problem = problem
  }
}

export type ArchiveReport =
  | { ok: true; info: VaultInfo; fileCount: number; totalBytes: number }
  | { ok: false; problem: ArchiveProblem }

type Analysis =
  | { ok: true; info: VaultInfo; files: ZipEntry[]; totalBytes: number }
  | { ok: false; problem: ArchiveProblem }

const infoDecoder = new TextDecoder('utf-8', { fatal: true })

/** Decompresses every entry once to check sizes and checksums, keeping only vault.json. */
function analyze(zip: Uint8Array, limits: ArchiveLimits): Analysis {
  let entries: ZipEntry[]
  let totalBytes = 0
  let infoBytes: Uint8Array | null = null
  try {
    entries = readZipEntries(zip, limits.maxFiles)
    for (const entry of entries) {
      if (entry.kind !== 'file') continue
      const keep = entry.path === VAULT_INFO_PATH && entry.size <= MAX_VAULT_INFO_BYTES
      const chunks: Uint8Array[] = []
      let kept = 0
      // The declared size may lie: never hold more than a vault.json can be. Extraction then
      // fails on the size mismatch, so a truncated copy is never used.
      const retain = (chunk: Uint8Array) => {
        kept += chunk.length
        if (kept <= MAX_VAULT_INFO_BYTES) chunks.push(chunk.slice())
      }
      totalBytes += extractEntry(
        zip,
        entry,
        limits.maxTotalBytes - totalBytes,
        keep ? retain : undefined,
      )
      if (keep) infoBytes = concat(chunks)
    }
  } catch (error) {
    if (error instanceof ZipFormatError) return { ok: false, problem: error.problem }
    throw error
  }

  if (infoBytes === null) return { ok: false, problem: 'no-vault' }
  let text: string
  try {
    text = infoDecoder.decode(infoBytes)
  } catch {
    return { ok: false, problem: 'no-vault' }
  }
  const parsed = parseVaultInfo(text)
  if (parsed.status === 'newer-schema') return { ok: false, problem: 'newer-schema' }
  if (parsed.status === 'corrupt') return { ok: false, problem: 'no-vault' }
  return {
    ok: true,
    info: parsed.info,
    files: entries.filter((entry) => entry.kind === 'file'),
    totalBytes,
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

/**
 * Zips every file of the vault, `.studydom/` included. Empty folders are not kept: VaultFS has
 * no way to create one. A file removed while exporting is left out.
 */
export async function exportVault(fs: VaultFS): Promise<Uint8Array> {
  const files: ZipInput[] = []
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind !== 'file') continue
    try {
      const { bytes, stat } = await fs.readBytes(entry.path)
      files.push({ path: entry.path, bytes, mtime: stat.mtime })
    } catch (error) {
      if (!isVaultFsError(error, 'not-found')) throw error
    }
  }
  return writeZip(files)
}

export function inspectArchive(
  zip: Uint8Array,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): Promise<ArchiveReport> {
  return new Promise((resolve) => {
    const analysis = analyze(zip, limits)
    resolve(
      analysis.ok
        ? {
            ok: true,
            info: analysis.info,
            fileCount: analysis.files.length,
            totalBytes: analysis.totalBytes,
          }
        : analysis,
    )
  })
}

/**
 * Writes the archive into an empty `target`, after validating all of it. Throws ArchiveError for
 * a refused archive (nothing written) and VaultFsError for storage failures (what was written is
 * removed when possible). vault.json is written last.
 */
export async function importVault(
  target: VaultFS,
  zip: Uint8Array,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): Promise<VaultInfo> {
  if ((await target.list('')).length > 0) {
    throw new VaultFsError('exists', '', { detail: 'the import target must be empty' })
  }
  const analysis = analyze(zip, limits)
  if (!analysis.ok) throw new ArchiveError(analysis.problem)

  const ordered = [
    ...analysis.files.filter((entry) => entry.path !== VAULT_INFO_PATH),
    ...analysis.files.filter((entry) => entry.path === VAULT_INFO_PATH),
  ]
  const topLevel = new Set<string>()
  try {
    for (const entry of ordered) {
      topLevel.add(entry.path.split('/')[0] ?? entry.path)
      await target.write(entry.path, extractBytes(zip, entry), { ifUnchanged: null })
    }
  } catch (error) {
    for (const name of topLevel) {
      await target.remove(name).catch(() => undefined)
    }
    if (error instanceof ZipFormatError) throw new ArchiveError(error.problem, { cause: error })
    throw error
  }
  return analysis.info
}

/**
 * Replaces the platform's active vault with the archive in one step. If anything fails, the
 * staged copy is discarded and the active vault is left exactly as it was.
 */
export async function replaceVault(
  platform: Platform,
  zip: Uint8Array,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): Promise<Vault> {
  const staged = await platform.stageVault()
  try {
    const info = await importVault(staged.fs, zip, limits)
    await staged.commit()
    return { fs: staged.fs, info }
  } catch (error) {
    await staged.discard().catch(() => undefined)
    throw error
  }
}

export function exportFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `study-dom-export-${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`
}
