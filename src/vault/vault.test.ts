import { decodeTime } from 'ulid'
import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { expectVaultFsError } from '@/platform/testing/vaultfs-contract'
import { VaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { META_DIR, SCHEMA_VERSION, createVault, openVault } from './vault'

const vaultFile = '.studydom/vault.json'
const now = new Date('2026-12-01T22:10:03.120Z')

async function fingerprint(fs: VaultFS): Promise<string> {
  const entries = await fs.list('', { recursive: true })
  const files = await Promise.all(
    entries.map(async (entry) =>
      entry.kind === 'file'
        ? `${entry.path} ${String(entry.size)} ${String(entry.mtime)} ${Array.from((await fs.readBytes(entry.path)).bytes).join(',')}`
        : `${entry.path}/`,
    ),
  )
  return files.join('\n')
}

/** Asserts that `action` neither changes any byte or stat nor triggers a single change event. */
async function expectUntouched(fs: VaultFS, action: () => Promise<unknown>): Promise<void> {
  const before = await fingerprint(fs)
  const events: VaultPath[][] = []
  const stop = fs.watch((paths) => {
    events.push(paths)
  })
  await action()
  await new Promise((resolve) => setTimeout(resolve, 10))
  stop()
  expect(events).toEqual([])
  expect(await fingerprint(fs)).toBe(before)
}

async function vaultWith(content: string | Uint8Array): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write('notes/grafos.md', '# Grafos\n')
  await fs.write(vaultFile, content)
  return fs
}

const validInfo = {
  schemaVersion: 1,
  vaultId: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
  createdAt: '2026-12-01T22:10:03.120Z',
}

describe('createVault', () => {
  it('writes vault.json with the schema version, a ULID and the creation time', async () => {
    const fs = createMemoryVaultFS()

    const vault = await createVault(fs, now)

    expect(META_DIR).toBe('.studydom')
    expect(SCHEMA_VERSION).toBe(1)
    expect(vault.fs).toBe(fs)
    expect(vault.info.schemaVersion).toBe(1)
    expect(vault.info.vaultId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(decodeTime(vault.info.vaultId)).toBe(now.getTime())
    expect(vault.info.createdAt).toBe('2026-12-01T22:10:03.120Z')
    const stored: unknown = JSON.parse((await fs.readText(vaultFile)).text)
    expect(stored).toEqual(vault.info)
  })

  it('gives each vault its own id', async () => {
    const first = await createVault(createMemoryVaultFS(), now)
    const second = await createVault(createMemoryVaultFS(), now)

    expect(first.info.vaultId).not.toBe(second.info.vaultId)
  })

  it('refuses to replace an existing vault.json, valid or not', async () => {
    const fs = await vaultWith('{ not json')

    await expectUntouched(fs, () => expectVaultFsError(createVault(fs, now), 'exists'))
  })

  it('refuses when the metadata folder is a file', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(META_DIR, 'oops')

    await expectUntouched(fs, () => expectVaultFsError(createVault(fs, now), 'exists'))
  })
})

describe('openVault', () => {
  it('reports an empty folder as empty', async () => {
    expect(await openVault(createMemoryVaultFS())).toEqual({ status: 'empty' })
  })

  it('reports files without vault.json as empty', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('notes/grafos.md', '# Grafos\n')
    await fs.write('.studydom/settings.json', '{}')

    expect(await openVault(fs)).toEqual({ status: 'empty' })
  })

  it('opens a vault that createVault made', async () => {
    const fs = createMemoryVaultFS()
    const created = await createVault(fs, now)

    expect(await openVault(fs)).toEqual({ status: 'ok', vault: { fs, info: created.info } })
  })

  it('accepts fields it does not know yet and keeps only the known ones', async () => {
    const fs = await vaultWith(JSON.stringify({ ...validInfo, futureField: true }))

    expect(await openVault(fs)).toEqual({ status: 'ok', vault: { fs, info: validInfo } })
  })

  it('accepts a creation time with a time zone offset', async () => {
    const info = { ...validInfo, createdAt: '2026-12-01T19:10:03-03:00' }
    const fs = await vaultWith(JSON.stringify(info))

    expect(await openVault(fs)).toMatchObject({ status: 'ok', vault: { info } })
  })

  it('reports a newer schema and reads nothing else from the file', async () => {
    const fs = await vaultWith(JSON.stringify({ schemaVersion: 2, somethingNew: [1, 2] }))

    let result: unknown
    await expectUntouched(fs, async () => {
      result = await openVault(fs)
    })
    expect(result).toEqual({ status: 'newer-schema', found: 2 })
  })

  it.each([
    ['invalid JSON', '{ "schemaVersion": 1, '],
    ['an empty file', ''],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
    ['a JSON number', '1'],
    ['a missing vaultId', JSON.stringify({ schemaVersion: 1, createdAt: validInfo.createdAt })],
    [
      'a missing schemaVersion',
      JSON.stringify({ vaultId: validInfo.vaultId, createdAt: validInfo.createdAt }),
    ],
    ['schemaVersion zero', JSON.stringify({ ...validInfo, schemaVersion: 0 })],
    ['a negative schemaVersion', JSON.stringify({ ...validInfo, schemaVersion: -2 })],
    ['a fractional schemaVersion', JSON.stringify({ ...validInfo, schemaVersion: 1.5 })],
    ['schemaVersion as text', JSON.stringify({ ...validInfo, schemaVersion: '2' })],
    ['an id that is not a ULID', JSON.stringify({ ...validInfo, vaultId: 'not-a-ulid' })],
    [
      'a lowercase ULID',
      JSON.stringify({ ...validInfo, vaultId: validInfo.vaultId.toLowerCase() }),
    ],
    ['a date that is not ISO 8601', JSON.stringify({ ...validInfo, createdAt: '01/12/2026' })],
    ['a numeric date', JSON.stringify({ ...validInfo, createdAt: 1796098105826 })],
  ])('reports %s as corrupt and changes nothing', async (_label, content) => {
    const fs = await vaultWith(content)

    let result: unknown
    await expectUntouched(fs, async () => {
      result = await openVault(fs)
    })
    expect(result).toMatchObject({ status: 'corrupt', reason: expect.any(String) as unknown })
  })

  it('reports bytes that are not UTF-8 as corrupt', async () => {
    const fs = await vaultWith(Uint8Array.from([0x7b, 0xff, 0xfe, 0x7d]))

    expect(await openVault(fs)).toMatchObject({ status: 'corrupt' })
  })

  it('reports an oversized vault.json as corrupt without parsing it', async () => {
    const padding = ' '.repeat(70 * 1024)
    const fs = await vaultWith(`${JSON.stringify(validInfo)}${padding}`)

    expect(await openVault(fs)).toMatchObject({ status: 'corrupt' })
  })

  it('reports a vault.json folder as corrupt', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`${vaultFile}/inside.json`, '{}')

    await expectUntouched(fs, async () => {
      expect(await openVault(fs)).toMatchObject({ status: 'corrupt' })
    })
  })

  it('reports a metadata file in place of the folder as corrupt', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(META_DIR, 'oops')

    await expectUntouched(fs, async () => {
      expect(await openVault(fs)).toMatchObject({ status: 'corrupt' })
    })
  })

  it('passes storage failures through instead of calling the vault empty', async () => {
    const unavailable = () => Promise.reject(new VaultFsError('unavailable'))
    const failing: VaultFS = {
      list: unavailable,
      stat: unavailable,
      readText: unavailable,
      readBytes: unavailable,
      write: unavailable,
      rename: unavailable,
      remove: unavailable,
      watch: () => () => undefined,
    }

    await expectVaultFsError(openVault(failing), 'unavailable')
  })
})
