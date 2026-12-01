import { ulid } from 'ulid'
import { z } from 'zod'
import { isVaultFsError, type VaultFS } from '@/platform/types'
import { joinPath } from './paths'

export const META_DIR = '.studydom'
export const SCHEMA_VERSION = 1
export const VAULT_INFO_PATH = joinPath(META_DIR, 'vault.json')
/** vault.json holds three short fields; anything far larger is not a vault.json worth parsing. */
export const MAX_VAULT_INFO_BYTES = 64 * 1024

export interface VaultInfo {
  schemaVersion: number
  vaultId: string
  createdAt: string
}

export interface Vault {
  fs: VaultFS
  info: VaultInfo
}

export type OpenResult =
  | { status: 'ok'; vault: Vault }
  | { status: 'empty' }
  | { status: 'newer-schema'; found: number }
  | { status: 'corrupt'; reason: string }

export const ULID_PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/

const schemaVersionOnly = z.object({ schemaVersion: z.number().int().positive() })

const vaultInfoSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  vaultId: z.string().regex(ULID_PATTERN, 'vaultId must be a ULID'),
  createdAt: z.iso.datetime({ offset: true }),
})

export type VaultInfoParse =
  | { status: 'ok'; info: VaultInfo }
  | { status: 'newer-schema'; found: number }
  | { status: 'corrupt'; reason: string }

/** Validates the text of a vault.json. The version is checked first: a newer schema may change any other field. */
export function parseVaultInfo(text: string): VaultInfoParse {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { status: 'corrupt', reason: 'vault.json is not valid JSON' }
  }
  const version = schemaVersionOnly.safeParse(data)
  if (version.success && version.data.schemaVersion > SCHEMA_VERSION) {
    return { status: 'newer-schema', found: version.data.schemaVersion }
  }
  const parsed = vaultInfoSchema.safeParse(data)
  if (!parsed.success) {
    return { status: 'corrupt', reason: `vault.json is invalid: ${z.prettifyError(parsed.error)}` }
  }
  return { status: 'ok', info: parsed.data }
}

export function serializeVaultInfo(info: VaultInfo): string {
  return `${JSON.stringify(info, null, 2)}\n`
}

/** Reads the vault in `fs` without writing anything, whatever it finds. */
export async function openVault(fs: VaultFS): Promise<OpenResult> {
  let metaEntries
  try {
    metaEntries = await fs.list(META_DIR)
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
    if ((await fs.stat(META_DIR)) !== null) {
      return { status: 'corrupt', reason: `${META_DIR} is a file, not a folder` }
    }
    return { status: 'empty' }
  }

  const entry = metaEntries.find((candidate) => candidate.path === VAULT_INFO_PATH)
  if (entry === undefined) return { status: 'empty' }
  if (entry.kind !== 'file') return { status: 'corrupt', reason: 'vault.json is a folder' }
  if (entry.size > MAX_VAULT_INFO_BYTES)
    return { status: 'corrupt', reason: 'vault.json is too large' }

  let text: string
  try {
    text = (await fs.readText(VAULT_INFO_PATH)).text
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return { status: 'empty' }
    if (isVaultFsError(error, 'io'))
      return { status: 'corrupt', reason: 'vault.json is not UTF-8 text' }
    throw error
  }

  const parsed = parseVaultInfo(text)
  return parsed.status === 'ok' ? { status: 'ok', vault: { fs, info: parsed.info } } : parsed
}

/** Creates vault.json in `fs`; throws VaultFsError('exists') if there already is one. */
export async function createVault(fs: VaultFS, now: Date = new Date()): Promise<Vault> {
  const info: VaultInfo = {
    schemaVersion: SCHEMA_VERSION,
    vaultId: ulid(now.getTime()),
    createdAt: now.toISOString(),
  }
  await fs.write(VAULT_INFO_PATH, serializeVaultInfo(info), { ifUnchanged: null })
  return { fs, info }
}
